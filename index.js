const axios = require('axios');
const CredentialGenerator = require('./src/generators/CredentialGenerator');
const { SessionManager, createSessionManager } = require('./src/session/SessionManager');
const {
    InputValidator,
    SecurityMonitor,
    SecureHeaders,
    CredentialSecurity,
    ErrorSecurity
} = require('./src/security/SecurityEnhancer');
const { convertBandwidthFields } = require('./src/utils/ByteConversion');

/**
 * 3X-UI API Client Library
 *
 * A Node.js client for managing 3x-ui panel APIs with automatic session management.
 * Now includes credential generation and advanced session management for web applications.
 *
 * @class ThreeXUI
 * @version 2.0.0
 * @author Helitha Guruge
 */
class ThreeXUI {
    /**
     * Creates a new ThreeXUI client instance
     *
     * @param {string} baseURL - The base URL of your 3x-ui server (e.g., 'https://your-server.com')
     * @param {string} username - Admin username for authentication
     * @param {string} password - Admin password for authentication
     * @param {Object} options - Configuration options
     * @param {Object} options.sessionManager - Session management configuration
     * @param {boolean} options.autoGenerateCredentials - Enable automatic credential generation
     * @param {number} options.timeout - Request timeout in milliseconds (default: 30000)
     * @throws {Error} If baseURL, username, or password is missing
     */
    constructor(baseURL, usernameOrOptions, password, options = {}) {
        if (!baseURL) {
            throw new Error('baseURL is required');
        }

        // Apply security validations
        this.baseURL = InputValidator.validateURL(baseURL);

        // Warning for common configuration error
        if (this.baseURL.endsWith('/panel') || this.baseURL.endsWith('/panel/')) {
            console.warn('WARNING: baseURL should NOT end with "/panel". The library appends this automatically. Please remove it from your configuration.');
            // Auto-fix for better user experience
            this.baseURL = this.baseURL.replace(/\/panel\/?$/, '');
        }

        // Object containing configs as 2nd parameter
        if (typeof usernameOrOptions === 'object' && usernameOrOptions !== null) {
            options = usernameOrOptions;
            this.username = options.username;
            this.password = options.password;
        } else {
            this.username = usernameOrOptions;
            this.password = password;
        }

        this.token = options.token || options.apiToken || null;

        if (this.token) {
            this.username = this.username || 'token-auth'; // prevent missing args error
            this.password = this.password || 'token-auth';
        } else {
            if (!this.username) {
                throw new Error('username is required');
            }
            if (!this.password) {
                throw new Error('password is required');
            }
            this.username = InputValidator.validateUsername(this.username);
            this.password = InputValidator.validatePassword(this.password);
        }

        this.cookie = null;
        this.csrfToken = null;
        this.options = options;
        this.loginMutex = false; // Add mutex to prevent concurrent logins
        this.loginRetryCount = 0; // Add retry counter
        this.maxLoginRetries = 3; // Maximum login attempts
        // Delay (ms) between forced re-login attempts on 401.
        // Helps avoid tripping fail2ban or 3x-ui login-rate limits,
        // especially in serverless environments where many cold-start
        // instances may race to re-authenticate simultaneously.
        this.loginRetryBackoff = options.loginRetryBackoff !== undefined
            ? options.loginRetryBackoff
            : 500;
        this.panelType = options.panelType || 'auto'; // 'modern', 'legacy', or 'auto' for detection

        // Initialize security monitoring
        this.securityMonitor = new SecurityMonitor({
            maxRequestsPerMinute: options.maxRequestsPerMinute || 60,
            maxLoginAttemptsPerHour: options.maxLoginAttemptsPerHour || 10
        });

        // Security configuration
        this.isDevelopment = options.isDevelopment || process.env.NODE_ENV === 'development';

        // Initialize session manager if provided
        if (options.sessionManager) {
            this.sessionManager = options.sessionManager instanceof SessionManager
                ? options.sessionManager
                : createSessionManager(options.sessionManager);
        } else {
            // Default to memory-based session management
            this.sessionManager = createSessionManager();
        }

        // Create axios instance with security best practices
        const secureHeaders = SecureHeaders.getSecureHeaders({
            userAgent: options.userAgent || '3xui-api-client/2.0.0 (Security-Enhanced)',
            enableCSP: options.enableCSP || false
        });

        if (this.token) {
            secureHeaders['Authorization'] = `Bearer ${this.token}`;
        }

        this.api = axios.create({
            baseURL: this.baseURL,
            timeout: options.timeout || 30000, // 30 second timeout
            maxRedirects: 5,
            validateStatus: (status) => status >= 200 && status < 300,
            headers: secureHeaders
        });

        // Add request interceptor for security headers
        this.api.interceptors.request.use((config) => {
            // Add security headers
            config.headers['X-Requested-With'] = 'XMLHttpRequest';
            return config;
        });

        // Add response interceptor for error handling
        this.api.interceptors.response.use(
            (response) => response,
            (error) => {
                if (error.code === 'ECONNABORTED') {
                    throw new Error('Request timeout - server took too long to respond');
                }
                if (error.code === 'ENOTFOUND') {
                    throw new Error(`Cannot connect to server: ${this.baseURL}`);
                }
                throw error;
            }
        );
    }

    /**
     * Login with session management support
     * @param {boolean} forceRefresh - Force a new login even if session exists
     * @returns {Object} Login response
     */
    async login(forceRefresh = false) {
        // If API token is configured, skip cookie auth
        if (this.token) {
            return {
                success: true,
                message: 'Authenticated successfully using API Token'
            };
        }

        // Check rate limiting first
        const identifier = CredentialSecurity.hashForLogging(this.username);
        if (!this.securityMonitor.checkRateLimit(identifier, 'login')) {
            const error = new Error('Rate limit exceeded for login attempts');
            ErrorSecurity.logError(error, { username: this.username, baseURL: this.baseURL });
            throw error;
        }

        // Increment retry count
        this.loginRetryCount++;
        // Check for existing valid session first
        if (!forceRefresh && this.sessionManager) {
            const existingSession = await this.sessionManager.getSession(this.baseURL, this.username);
            if (existingSession && existingSession.cookie) {
                this.cookie = existingSession.cookie;
                this.api.defaults.headers.Cookie = this.cookie;
                if (existingSession.csrfToken) {
                    this.csrfToken = existingSession.csrfToken;
                }
                // Restore panel type from session if auto-detection was used
                if (existingSession.panelType && this.panelType === 'auto') {
                    this.panelType = existingSession.panelType;
                }
                // Reset retry count on successful session restore
                this.loginRetryCount = 0;
                return {
                    success: true,
                    fromCache: true,
                    data: { msg: 'Session restored from cache' }
                };
            }
        }

        try {
            // On a forced re-login (e.g. stale-session recovery in
            // _retryAfterRelogin), the axios instance still carries the
            // previous, now-stale session cookie as a default header. Some
            // panels' /csrf-token endpoint does not reissue a Set-Cookie when
            // a session cookie is already attached to the request, which
            // makes _getCsrfToken() below return null (no fresh cookie to
            // pair with the token) and sends /login without the
            // X-CSRF-Token it requires - failing with a confusing 403 that
            // masks the original error. Clear the stale cookie first so the
            // CSRF handshake starts from a clean, anonymous state.
            if (forceRefresh) {
                this.cookie = null;
                this.csrfToken = null;
                delete this.api.defaults.headers.Cookie;
            }

            const params = new URLSearchParams();
            params.append('username', this.username);
            params.append('password', this.password);

            const loginHeaders = {
                'Content-Type': 'application/x-www-form-urlencoded'
            };

            // Newer (React-based) 3x-ui panels require a CSRF token + session
            // cookie obtained from /csrf-token before /login will accept
            // credentials. Older (Vue-based) panels don't expose this
            // endpoint (404), in which case we fall back to the classic
            // direct login below.
            const csrfInfo = await this._getCsrfToken();
            if (csrfInfo) {
                loginHeaders['X-CSRF-Token'] = csrfInfo.token;
                loginHeaders['Cookie'] = csrfInfo.cookie;
            }

            // Try modern endpoint first (/panel/api/login), then fall back to legacy endpoint (/login)
            // This supports both newer (React-based) and older (Vue-based) 3x-ui panels
            let response;
            let detectedPanelType = this.panelType;

            // Determine which endpoint to try based on panelType setting
            const tryModernFirst = this.panelType !== 'legacy';
            const tryLegacyFallback = this.panelType !== 'modern';

            if (tryModernFirst) {
                // Try modern endpoint first (/panel/api/login)
                try {
                    response = await this.api.post('/panel/api/login', params, {
                        headers: loginHeaders
                    });
                    if (this.panelType === 'auto') {
                        detectedPanelType = 'modern';
                    }
                } catch (modernError) {
                    // If modern endpoint fails and fallback is enabled, try legacy endpoint
                    if (tryLegacyFallback) {
                        try {
                            response = await this.api.post('/login', params, {
                                headers: loginHeaders
                            });
                            if (this.panelType === 'auto') {
                                detectedPanelType = 'legacy';
                            }
                        } catch (legacyError) {
                            // Both endpoints failed, throw a combined error that
                            // preserves the actual legacy failure reason instead
                            // of masking it with the modern endpoint's error.
                            throw new Error(
                                'Login failed on both modern (/panel/api/login) and legacy (/login) endpoints: ' +
                                `modern: ${modernError.message}; legacy: ${legacyError.message}`,
                                { cause: legacyError }
                            );
                        }
                    } else {
                        throw modernError;
                    }
                }
            } else {
                // Try legacy endpoint first (/login) if explicitly set
                response = await this.api.post('/login', params, {
                    headers: loginHeaders
                });
                detectedPanelType = 'legacy';
            }

            if (response.data.success) {
                const cookies = response.headers['set-cookie'];
                if (cookies && cookies.length > 0) {
                    this.cookie = cookies[0].split(';')[0];
                    this.api.defaults.headers.Cookie = this.cookie;

                    // On newer panels, every non-safe request (POST/PUT/DELETE)
                    // also requires this CSRF token, not just /login.
                    if (csrfInfo) {
                        this.csrfToken = csrfInfo.token;
                    }

                    // Update panel type after successful detection
                    if (this.panelType === 'auto') {
                        this.panelType = detectedPanelType;
                    }

                    // Store session if session manager is available
                    if (this.sessionManager) {
                        try {
                            await this.sessionManager.storeSession(this.baseURL, this.username, {
                                cookie: this.cookie,
                                csrfToken: this.csrfToken,
                                panelType: detectedPanelType, // Store detected panel type for future use
                                loginTime: new Date().toISOString()
                            });
                        } catch (sessionError) {
                            console.warn('Failed to store session, continuing without cache:', sessionError.message);
                        }
                    }
                    // Reset retry count on successful login
                    this.loginRetryCount = 0;
                } else {
                    throw new Error('Login failed: No session cookie received.');
                }
                return {
                    success: true,
                    fromCache: false,
                    cookie: this.cookie, // Explicitly return the cookie
                    headers: response.headers,
                    data: response.data
                };
            } else {
                throw new Error(`Login failed: ${response.data.msg}`);
            }
        } catch (error) {
            // Log the error securely
            ErrorSecurity.logError(error, {
                username: this.username,
                baseURL: this.baseURL,
                action: 'login'
            });

            // Log suspicious activity for multiple failed logins
            if (this.loginRetryCount >= this.maxLoginRetries) {
                this.securityMonitor.logSuspiciousActivity('multiple_failed_logins', {
                    username: CredentialSecurity.hashForLogging(this.username),
                    attempts: this.loginRetryCount
                });
            }

            // Return sanitized error
            const sanitizedError = ErrorSecurity.sanitizeError(error, this.isDevelopment);
            throw sanitizedError;
        }
    }

    /**
     * Detect newer (React-based) 3x-ui panels and obtain the CSRF token +
     * session cookie required by their /login endpoint.
     *
     * Older (Vue-based) panels don't expose /csrf-token and respond with a
     * 404, in which case this returns null so login() falls back to the
     * classic direct login flow.
     *
     * @returns {Promise<{token: string, cookie: string} | null>}
     */
    async _getCsrfToken() {
        try {
            const response = await this.api.get('/csrf-token', {
                headers: { 'X-Requested-With': 'XMLHttpRequest' },
                validateStatus: (status) => status === 200 || status === 404
            });

            if (response.status !== 200 || !response.data || !response.data.success || !response.data.obj) {
                return null;
            }

            const cookies = response.headers['set-cookie'];
            if (!cookies || cookies.length === 0) {
                return null;
            }

            return {
                token: response.data.obj,
                cookie: cookies[0].split(';')[0]
            };
        } catch {
            // /csrf-token unreachable or errored - treat as an old panel
            // and let login() proceed with the classic flow.
            return null;
        }
    }

    /**
     * Logout and clear session
     */
    async logout() {
        try {
            await this._request('get', '/logout');
        } catch {
            // Ignore server-side logout errors, proceed to clear local session
        }

        this.cookie = null;
        this.csrfToken = null;
        delete this.api.defaults.headers.Cookie;

        if (this.sessionManager) {
            await this.sessionManager.deleteSession(this.baseURL, this.username);
        }
    }

    /**
     * Check if Two-Factor Authentication is enabled
     * @returns {Promise<Object>} 2FA status
     */
    getTwoFactorEnable() {
        return this._request('post', '/getTwoFactorEnable');
    }

    /**
     * @param {string} method
     * @param {string} path
     * @param {*} data
     * @param {Object} extraHeaders
     * @param {Object} [requestOptions] - Extra axios request config to merge in verbatim
     *   (e.g. `{ responseType: 'arraybuffer' }` for binary downloads like `getDb()`).
     */
    async _request(method, path, data = {}, extraHeaders = {}, requestOptions = {}) {
        // Check session validity first with mutex protection if token is not provided
        if (!this.token) {
            if (!this.loginMutex && this.sessionManager && !await this.sessionManager.hasValidSession(this.baseURL, this.username)) {
                await this._ensureAuthenticated();
            } else if (!this.loginMutex && !this.cookie) {
                await this._ensureAuthenticated();
            }
        }

        try {
            const response = await this.api.request({
                method,
                url: path,
                data,
                headers: { ...this._buildRequestHeaders(method), ...extraHeaders },
                ...requestOptions
            });

            // Some panels answer a stale/expired session with HTTP 200 plus an
            // HTML login page (a redirect-then-200) instead of an explicit
            // 401/404. For cookie auth, treat that HTML body where JSON was
            // expected as a lost session and recover transparently.
            if (!this.token && this._looksLikeLoginPage(response.data)) {
                return await this._retryAfterRelogin(method, path, data, extraHeaders, requestOptions);
            }

            // Reset retry counter on successful request
            this.loginRetryCount = 0;
            return response.data;
        } catch (error) {
            if (this._isStaleSessionError(error)) {
                if (this.token) {
                    // Token auth: a 401 means the token itself is invalid, so
                    // retrying will not help. A 404 is a genuine missing
                    // resource (the token never goes "stale"), so surface it
                    // unchanged.
                    if (error.response && error.response.status === 401) {
                        throw new Error('API Token is invalid or expired. Please check your credentials.', { cause: error });
                    }
                    throw error;
                }
                // Cookie session may have expired. Different 3x-ui versions/forks
                // are inconsistent about the signal (401, 404, or an HTML login
                // page), so we recover the same way for each: one bounded,
                // backed-off forced re-login + retry.
                return await this._retryAfterRelogin(method, path, data, extraHeaders, requestOptions);
            }
            throw error;
        }
    }

    /**
     * Call the 3x-ui v3 route, falling back to the v2 route on a panel that
     * does not have it.
     */
    async _v3OrV2(v3, v2) {
        try {
            return await v3();
        } catch (error) {
            if (error.response && error.response.status === 404) {
                return await v2();
            }
            throw error;
        }
    }

    /**
     * Call a route that 3x-ui v3 removed, saying what to use when it is missing
     * instead of passing on a bare 404.
     */
    async _v2Only(call, hint) {
        try {
            return await call();
        } catch (error) {
            if (error.response && error.response.status === 404) {
                error.message = `${error.message}. 3x-ui v3 removed this route: ${hint}`;
            }
            throw error;
        }
    }

    /**
     * Decide whether an error from an authenticated request indicates a lost
     * cookie session that warrants a forced re-login. Different 3x-ui forks
     * reject a stale session with 401, with 404 (the auth-gated route falls
     * through to a generic not-found handler when not logged in), or by
     * returning an HTML login page where JSON was expected.
     *
     * @param {*} error - Error thrown by the axios request
     * @returns {boolean} True if the error looks like a session failure
     */
    _isStaleSessionError(error) {
        if (!error || !error.response) {
            return false;
        }
        const status = error.response.status;
        if (status === 401 || status === 404) {
            return true;
        }
        return this._looksLikeLoginPage(error.response.data);
    }

    /**
     * Heuristic for a panel returning its HTML login page in place of the
     * expected JSON envelope. Every authenticated endpoint here returns JSON
     * (or, for getDb, a "SQLite format 3" string), so an HTML document body is
     * itself the anomaly that signals a redirect to the login screen.
     *
     * @param {*} data - Response body
     * @returns {boolean} True if the body looks like an HTML login page
     */
    _looksLikeLoginPage(data) {
        if (typeof data !== 'string') {
            return false;
        }
        const trimmed = data.trim().toLowerCase();
        return trimmed.startsWith('<!doctype html') || trimmed.startsWith('<html');
    }

    /**
     * Force a fresh login and retry the original request once, honoring the
     * shared retry budget and backoff. Used for cookie-auth session recovery
     * regardless of whether the panel signalled with 401, 404, or a login-page
     * body, so consumers never have to reimplement session recovery themselves.
     *
     * @param {string} method - HTTP method
     * @param {string} path - Request path
     * @param {Object} data - Request body
     * @param {Object} extraHeaders - Additional headers to merge
     * @returns {Promise<*>} The retried response data
     */
    async _retryAfterRelogin(method, path, data, extraHeaders, requestOptions = {}) {
        // Bound the recovery to a single retry budget to avoid login storms
        // (e.g. tripping fail2ban) when many instances race to re-authenticate.
        if (this.loginRetryCount >= this.maxLoginRetries) {
            throw new Error('Maximum login retry attempts exceeded. Check your credentials.');
        }
        if (this.loginRetryBackoff > 0) {
            await new Promise(resolve => setTimeout(resolve, this.loginRetryBackoff));
        }
        await this._ensureAuthenticated(true); // Force refresh
        const response = await this.api.request({
            method,
            url: path,
            data,
            headers: { ...this._buildRequestHeaders(method), ...extraHeaders },
            ...requestOptions
        });
        this.loginRetryCount = 0;
        return response.data;
    }

    /**
     * Build per-request headers, including the JSON content type for POST
     * bodies and (on cookie-authenticated sessions against newer
     * React-based panels) the X-CSRF-Token header required for non-safe
     * HTTP methods.
     *
     * @param {string} method - HTTP method for the request
     * @returns {Object} Headers to merge into the request
     */
    _buildRequestHeaders(method) {
        const headers = {};

        if (method.toLowerCase() === 'post') {
            headers['Content-Type'] = 'application/json';
        }

        const isSafeMethod = ['get', 'head', 'options'].includes(method.toLowerCase());
        if (!isSafeMethod && !this.token && this.csrfToken) {
            headers['X-CSRF-Token'] = this.csrfToken;
        }

        return headers;
    }

    /**
     * Ensure authentication with mutex protection
     * @param {boolean} forceRefresh - Force a new login
     */
    async _ensureAuthenticated(forceRefresh = false) {
        // Prevent concurrent login attempts
        if (this.loginMutex) {
            // Wait for ongoing login to complete
            while (this.loginMutex) {
                await new Promise(resolve => setTimeout(resolve, 100));
            }
            return;
        }

        this.loginMutex = true;
        try {
            await this.login(forceRefresh);
        } finally {
            this.loginMutex = false;
        }
    }

    // ===========================================
    // CREDENTIAL GENERATION METHODS
    // ===========================================

    /**
     * Generate credentials for a specific protocol
     * @param {string} protocol - Protocol name (vless, vmess, trojan, etc.)
     * @param {Object} options - Generation options
     * @returns {Object} Generated credentials
     */
    generateCredentials(protocol, options = {}) {
        return CredentialGenerator.generateForProtocol(protocol, options);
    }

    /**
     * Generate UUID for VLESS/VMess protocols
     * @param {boolean} secure - Use cryptographically secure generation
     * @returns {string} UUID
     */
    generateUUID(secure = true) {
        return secure ? CredentialGenerator.generateSecureUUID() : CredentialGenerator.generateUUID();
    }

    /**
     * Generate password for Trojan/Shadowsocks protocols
     * @param {number} length - Password length
     * @param {Object} options - Password options
     * @returns {string} Generated password
     */
    generatePassword(length = 16, options = {}) {
        return CredentialGenerator.generatePassword(length, options);
    }

    /**
     * Generate bulk credentials for multiple clients
     * @param {string} protocol - Protocol name
     * @param {number} count - Number of credentials to generate
     * @param {Object} options - Generation options
     * @returns {Array} Array of credentials
     */
    generateBulkCredentials(protocol, count, options = {}) {
        return CredentialGenerator.generateBulk(protocol, count, options);
    }

    /**
     * Get available cipher methods for Shadowsocks
     * @returns {Array} Array of cipher methods
     */
    getShadowsocksCiphers() {
        return CredentialGenerator.getShadowsocksCipherMethods();
    }

    /**
     * Get recommended cipher for Shadowsocks
     * @returns {string} Recommended cipher
     */
    getRecommendedShadowsocksCipher() {
        return CredentialGenerator.getRecommendedShadowsocksCipher();
    }

    /**
     * Generate WireGuard key pair
     * @returns {Object} Key pair with helper methods
     */
    generateWireGuardKeys() {
        return CredentialGenerator.generateWireGuardKeys();
    }

    /**
     * Generate Reality key pair for anti-censorship
     * @returns {Object} Reality key pair with helper methods
     */
    generateRealityKeys() {
        return CredentialGenerator.generateRealityKeys();
    }

    /**
     * Generate random port number
     * @param {number} min - Minimum port
     * @param {number} max - Maximum port
     * @returns {number} Random port
     */
    generatePort(min = 10000, max = 65535) {
        return CredentialGenerator.generatePort(min, max);
    }

    /**
     * Validate generated credentials
     * @param {Object} credentials - Credentials to validate
     * @param {string} protocol - Protocol name
     * @returns {Object} Validation result
     */
    validateCredentials(credentials, protocol) {
        return CredentialGenerator.validateCredentials(credentials, protocol);
    }

    // ===========================================
    // ENHANCED CLIENT MANAGEMENT WITH AUTO-GENERATION
    // ===========================================

    /**
     * Add client with automatic credential generation
     * @param {number} inboundId - Inbound ID
     * @param {string} protocol - Protocol type
     * @param {Object} options - Client options
     * @returns {Object} Created client with credentials
     */
    async addClientWithCredentials(inboundId, protocol, options = {}) {
        const credentials = this.generateCredentials(protocol, options);

        // Routed through the Modern Client API (addModernClient), which
        // does its own GB->bytes conversion - pass totalGB in GB here, not
        // pre-converted, to avoid converting it twice. The legacy
        // /panel/api/inbounds/addClient route this used to call is removed
        // on v3.x panels (see CLAUDE.md).
        const client = {
            ...credentials,
            enable: true,
            expiryTime: options.expiryTime || 0,
            limitIp: options.limitIp || 0,
            totalGB: options.totalGB || 0,
            subId: options.subId || this.generateUUID()
        };

        const result = await this.addModernClient({ inboundIds: [inboundId], client });
        return {
            ...result,
            credentials,
            protocol
        };
    }

    /**
     * Update client with automatic credential management
     * @param {string} clientId - Client UUID/ID
     * @param {number} inboundId - Inbound ID
     * @param {Object} options - Update options
     * @param {number} [options.expiryTime] - Expiry as a Unix ms timestamp (0 = never)
     * @param {number} [options.expiryDays] - Expiry as days from now (0 = never).
     *   Passing both expiryTime and expiryDays returns `success: false`.
     * @returns {Object} Update result
     */
    async updateClientWithCredentials(clientId, inboundId, options = {}) {
        try {
            const { expiryTime, expiryDays } = options;
            const hasExpiryTime = expiryTime !== undefined && expiryTime !== null;
            const hasExpiryDays = expiryDays !== undefined && expiryDays !== null;
            if (hasExpiryTime && hasExpiryDays) {
                throw new Error('Pass either expiryTime or expiryDays, not both');
            }
            // NaN serializes to null, which would not be the expiry asked for.
            if ((hasExpiryTime && !Number.isFinite(Number(expiryTime))) ||
                (hasExpiryDays && !Number.isFinite(Number(expiryDays)))) {
                throw new Error('expiryTime and expiryDays must be numbers');
            }

            // First, get the current inbound to locate the client by its
            // VLESS/VMess UUID (id) or Trojan/Shadowsocks password.
            const inboundData = await this.getInbound(inboundId);

            if (!inboundData.success || !inboundData.obj) {
                throw new Error(`Failed to get inbound ${inboundId} for client update`);
            }

            // `settings` comes back as a JSON string on some panel versions
            // and as an already-parsed object on others (v3.7.0+) - handle both.
            const currentSettings = typeof inboundData.obj.settings === 'string'
                ? JSON.parse(inboundData.obj.settings)
                : inboundData.obj.settings;
            const existingClients = currentSettings.clients || [];

            const clientIndex = existingClients.findIndex(
                client => client.id === clientId || client.password === clientId
            );
            if (clientIndex === -1) {
                throw new Error(`Client with ID ${clientId} not found in inbound ${inboundId}`);
            }
            const email = existingClients[clientIndex].email;
            if (!email) {
                throw new Error(`Client with ID ${clientId} has no email - cannot update via the Modern Client API`);
            }

            // The Modern Client API's update endpoint replaces the entire
            // client row rather than patching it, so every field must be
            // resent or it gets silently cleared (e.g. `flow`). Load the
            // authoritative full record first.
            const fullClient = await this.getClient(email);
            if (!fullClient.success || !fullClient.obj || !fullClient.obj.client) {
                throw new Error(`Failed to load full client record for ${email}`);
            }
            const current = fullClient.obj.client;

            // Convert bandwidth fields (GB to bytes)
            const convertedOptions = convertBandwidthFields(options);

            let newExpiryTime = current.expiryTime;
            if (hasExpiryTime) {
                newExpiryTime = expiryTime;
            } else if (hasExpiryDays) {
                newExpiryTime = Number(expiryDays) === 0 ? 0 : Date.now() + (expiryDays * 24 * 60 * 60 * 1000);
            }

            // Convert user-friendly options to API format, merged over the
            // full existing record so untouched fields are preserved as-is.
            // `id` (the read-only numeric row id from getClient()) and
            // `allowedIPs` (typed as a string on read but an array on
            // write, for WireGuard peers) are dropped: resending either as
            // read from GET fails the update endpoint's own validation.
            const processedOptions = {
                ...current,
                email: convertedOptions.email || current.email,
                limitIp: convertedOptions.limitIp !== undefined ? convertedOptions.limitIp : current.limitIp,
                totalGB: convertedOptions.totalGB !== undefined ? convertedOptions.totalGB : current.totalGB,
                expiryTime: newExpiryTime,
                enable: convertedOptions.enable !== undefined ? convertedOptions.enable : current.enable,
                flow: convertedOptions.flow || current.flow,
                subId: convertedOptions.subId || current.subId
            };
            delete processedOptions.id;
            delete processedOptions.allowedIPs;

            const result = await this._request('post', `/panel/api/clients/update/${encodeURIComponent(email)}`, processedOptions);
            return {
                ...result,
                updatedOptions: processedOptions,
                conversions: {
                    totalGB: convertedOptions.totalGB !== undefined ? `${options.totalGB} GB → ${convertedOptions.totalGB} bytes` : 'unchanged',
                    expiryDays: hasExpiryDays
                        ? `${expiryDays} days → ${newExpiryTime === 0 ? 'never' : new Date(newExpiryTime).toISOString()}`
                        : 'unchanged'
                }
            };
        } catch (error) {
            return {
                success: false,
                message: error.message,
                error: error.message,
                details: 'updateClientWithCredentials failed - check client ID and inbound ID'
            };
        }
    }

    // ===========================================
    // SESSION MANAGEMENT METHODS
    // ===========================================

    /**
     * Get session statistics
     * @returns {Object} Session statistics
     */
    async getSessionStats() {
        if (this.sessionManager) {
            return await this.sessionManager.getStats();
        }
        return { message: 'Session manager not initialized' };
    }

    /**
     * Clear all cached sessions
     */
    async clearAllSessions() {
        if (this.sessionManager) {
            await this.sessionManager.clearAllSessions();
        }
    }

    /**
     * Check if current session is valid
     * @returns {boolean} Session validity
     */
    async isSessionValid() {
        if (this.token) {
            return true;
        }
        if (this.sessionManager) {
            return await this.sessionManager.hasValidSession(this.baseURL, this.username);
        }
        return !!this.cookie;
    }

    // ===========================================
    // MODERN API METHODS (3X-UI >= 2.x)
    // ===========================================

    // --- Clients ---

    /**
     * Get list of all clients
     * @returns {Promise<Object>} Formatted list of all clients
     */
    getClients() {
        return this._request('get', '/panel/api/clients/list');
    }

    /**
     * Get paginated list of clients
     * @param {Object} params - Pagination parameters
     * @param {number} params.page - Page number (default: 1)
     * @param {number} params.size - Items per page (default: 10)
     * @param {string} params.sort - Sort field (e.g., 'email', 'expireTime')
     * @param {string} params.order - Sort order ('asc' or 'desc')
     * @param {string} params.email - Filter by email
     * @returns {Promise<Object>} Paginated clients
     */
    getPagedClients(params = {}) {
        const queryParams = new URLSearchParams();
        if (params.page !== undefined) {
            queryParams.append('page', params.page);
        }
        if (params.size !== undefined) {
            queryParams.append('size', params.size);
        }
        if (params.sort !== undefined) {
            queryParams.append('sort', params.sort);
        }
        if (params.order !== undefined) {
            queryParams.append('order', params.order);
        }
        if (params.email !== undefined) {
            queryParams.append('email', params.email);
        }

        const queryString = queryParams.toString();
        const url = queryString ? `/panel/api/clients/list/paged?${queryString}` : '/panel/api/clients/list/paged';

        return this._request('get', url);
    }

    /**
     * Get client by email
     * @param {string} email - Exact client email address
     * @returns {Promise<Object>} Client metadata
     */
    getClient(email) {
        return this._request('get', `/panel/api/clients/get/${encodeURIComponent(email)}`);
    }

    /**
     * Get client traffic by email
     * @param {string} email - Exact client email
     * @returns {Promise<Object>} Client traffic details
     */
    getClientTraffic(email) {
        return this._request('get', `/panel/api/clients/traffic/${encodeURIComponent(email)}`);
    }

    /**
     * Get subscription links for a client by subscription ID
     * @param {string} subId - Subscription ID (UUID)
     * @returns {Promise<Object>} Subscription details and links
     */
    getSubLinks(subId) {
        return this._request('get', `/panel/api/clients/subLinks/${encodeURIComponent(subId)}`);
    }

    /**
     * Get generic client links by email
     * @param {string} email - Exact client email
     * @returns {Promise<Object>} Link strings
     */
    getClientLinks(email) {
        return this._request('get', `/panel/api/clients/links/${encodeURIComponent(email)}`);
    }

    /**
     * Add a new client via Modern API
     * @param {Object} data - Client payload
     * @returns {Promise<Object>} Addition response
     */
    addModernClient(data) {
        const convertedData = {
            ...data,
            client: data.client ? convertBandwidthFields(data.client) : undefined
        };
        return this._request('post', '/panel/api/clients/add', convertedData);
    }

    /**
     * Update client by email via Modern API
     * @param {string} email - Exact client email
     * @param {Object} data - Update payload
     * @returns {Promise<Object>} Update response
     */
    updateModernClient(email, data) {
        const convertedData = convertBandwidthFields(data);
        return this._request('post', `/panel/api/clients/update/${encodeURIComponent(email)}`, convertedData);
    }

    /**
     * Delete client by email via Modern API
     * @param {string} email - Exact client email
     * @returns {Promise<Object>} Delete response
     */
    deleteModernClient(email) {
        return this._request('post', `/panel/api/clients/del/${encodeURIComponent(email)}`);
    }

    attachClientToInbounds(email, data) {
        return this._request('post', `/panel/api/clients/${encodeURIComponent(email)}/attach`, data);
    }

    detachClientFromInbounds(email, data) {
        return this._request('post', `/panel/api/clients/${encodeURIComponent(email)}/detach`, data);
    }

    resetAllModernClientTraffics() {
        return this._request('post', '/panel/api/clients/resetAllTraffics');
    }

    deleteDepletedModernClients() {
        return this._request('post', '/panel/api/clients/delDepleted');
    }

    bulkAdjustModernClients(data) {
        return this._request('post', '/panel/api/clients/bulkAdjust', data);
    }

    bulkDeleteModernClients(data) {
        return this._request('post', '/panel/api/clients/bulkDel', data);
    }

    bulkCreateModernClients(data) {
        return this._request('post', '/panel/api/clients/bulkCreate', data);
    }

    bulkAttachModernClients(data) {
        return this._request('post', '/panel/api/clients/bulkAttach', data);
    }

    bulkDetachModernClients(data) {
        return this._request('post', '/panel/api/clients/bulkDetach', data);
    }

    bulkResetTrafficModernClients(data) {
        return this._request('post', '/panel/api/clients/bulkResetTraffic', data);
    }

    resetModernClientTrafficByEmail(email) {
        return this._request('post', `/panel/api/clients/resetTraffic/${encodeURIComponent(email)}`);
    }

    updateModernClientTrafficByEmail(email, data) {
        return this._request('post', `/panel/api/clients/updateTraffic/${encodeURIComponent(email)}`, data);
    }

    getModernClientIps(email) {
        return this._request('post', `/panel/api/clients/ips/${encodeURIComponent(email)}`);
    }

    clearModernClientIps(email) {
        return this._request('post', `/panel/api/clients/clearIps/${encodeURIComponent(email)}`);
    }

    getOnlines() {
        return this._request('post', '/panel/api/clients/onlines');
    }

    getModernLastOnline() {
        return this._request('post', '/panel/api/clients/lastOnline');
    }

    // --- Client Groups ---

    /**
     * Get list of all client groups
     * @returns {Promise<Object>} List of client groups
     */
    getGroups() {
        return this._request('get', '/panel/api/clients/groups');
    }

    /**
     * Get list of emails belonging to a specific group
     * @param {string} groupName - The name of the group
     * @returns {Promise<Object>} List of emails in the group
     */
    getGroupEmails(groupName) {
        return this._request('get', `/panel/api/clients/groups/${encodeURIComponent(groupName)}/emails`);
    }

    createGroup(data) {
        return this._request('post', '/panel/api/clients/groups/create', data);
    }

    renameGroup(data) {
        return this._request('post', '/panel/api/clients/groups/rename', data);
    }

    deleteGroup(data) {
        return this._request('post', '/panel/api/clients/groups/delete', data);
    }

    bulkAddGroups(data) {
        return this._request('post', '/panel/api/clients/groups/bulkAdd', data);
    }

    bulkRemoveGroups(data) {
        return this._request('post', '/panel/api/clients/groups/bulkRemove', data);
    }

    // --- Nodes ---

    /**
     * Get list of all nodes
     * @returns {Promise<Object>} List of nodes
     */
    getNodes() {
        return this._request('get', '/panel/api/nodes/list');
    }

    /**
     * Get specific node by ID
     * @param {number|string} id - Node ID
     * @returns {Promise<Object>} Node details
     */
    getNode(id) {
        return this._request('get', `/panel/api/nodes/get/${encodeURIComponent(id)}`);
    }

    /**
     * Get history metrics for a node
     * @param {number|string} id - Node ID
     * @param {string} metric - Metric name (e.g., 'cpu', 'memory')
     * @param {string} bucket - Time bucket size
     * @returns {Promise<Object>} Node history data
     */
    getNodeHistory(id, metric, bucket) {
        return this._request('get', `/panel/api/nodes/history/${encodeURIComponent(id)}/${encodeURIComponent(metric)}/${encodeURIComponent(bucket)}`);
    }

    addNode(data) {
        return this._request('post', '/panel/api/nodes/add', data);
    }

    updateNode(id, data) {
        return this._request('post', `/panel/api/nodes/update/${encodeURIComponent(id)}`, data);
    }

    deleteNode(id) {
        return this._request('post', `/panel/api/nodes/del/${encodeURIComponent(id)}`);
    }

    /**
     * Enable or disable a node.
     * @param {number|string} id - Node ID
     * @param {boolean} [enable] - Desired enabled state. If omitted, the panel toggles the current state.
     * @returns {Promise<Object>} Result of the operation
     */
    setNodeEnable(id, enable) {
        const data = typeof enable === 'boolean' ? { enable } : {};
        return this._request('post', `/panel/api/nodes/setEnable/${encodeURIComponent(id)}`, data);
    }

    testNode(data) {
        return this._request('post', '/panel/api/nodes/test', data);
    }

    probeNode(id) {
        return this._request('post', `/panel/api/nodes/probe/${encodeURIComponent(id)}`);
    }

    // --- Custom Geo ---

    /**
     * Get list of custom geo sites/ips
     * @returns {Promise<Object>} List of custom geos
     */
    getCustomGeos() {
        return this._v2Only(
            () => this._request('get', '/panel/api/custom-geo/list'),
            'custom geo files are no longer supported by the panel');
    }

    /**
     * Get aliases for custom geos
     * @returns {Promise<Object>} Custom geo aliases
     */
    getGeoAliases() {
        return this._v2Only(
            () => this._request('get', '/panel/api/custom-geo/aliases'),
            'custom geo files are no longer supported by the panel');
    }

    addCustomGeo(data) {
        return this._v2Only(
            () => this._request('post', '/panel/api/custom-geo/add', data),
            'custom geo files are no longer supported by the panel');
    }

    updateCustomGeo(id, data) {
        return this._v2Only(
            () => this._request('post', `/panel/api/custom-geo/update/${encodeURIComponent(id)}`, data),
            'custom geo files are no longer supported by the panel');
    }

    deleteCustomGeo(id) {
        return this._v2Only(
            () => this._request('post', `/panel/api/custom-geo/delete/${encodeURIComponent(id)}`),
            'custom geo files are no longer supported by the panel');
    }

    downloadCustomGeo(id) {
        return this._v2Only(
            () => this._request('post', `/panel/api/custom-geo/download/${encodeURIComponent(id)}`),
            'custom geo files are no longer supported by the panel');
    }

    updateAllCustomGeo() {
        return this._v2Only(
            () => this._request('post', '/panel/api/custom-geo/update-all'),
            'custom geo files are no longer supported by the panel');
    }

    // ===========================================
    // ORIGINAL API METHODS (UNCHANGED)
    // ===========================================

    // Inbounds
    getInbounds() {
        return this._request('get', '/panel/api/inbounds/list');
    }

    getInbound(id) {
        return this._request('get', `/panel/api/inbounds/get/${id}`);
    }

    addInbound(inboundConfig) {
        // Validate inbound configuration for security
        const validatedConfig = InputValidator.validateInboundConfig(inboundConfig);
        return this._request('post', '/panel/api/inbounds/add', validatedConfig);
    }

    deleteInbound(id) {
        return this._request('post', `/panel/api/inbounds/del/${id}`);
    }

    updateInbound(id, inboundConfig) {
        // Validate inbound configuration for security
        const validatedConfig = InputValidator.validateInboundConfig(inboundConfig);
        return this._request('post', `/panel/api/inbounds/update/${id}`, validatedConfig);
    }

    /**
     * Import one or more inbounds. The panel endpoint only accepts a single
     * inbound per request (as a form-encoded `data` field containing the
     * inbound JSON), so each inbound is sent as a separate request.
     * @param {Object|Object[]} inbounds - Inbound configuration, or array of configurations
     * @returns {Promise<Object[]>} One response object per imported inbound
     */
    importInbounds(inbounds) {
        const list = Array.isArray(inbounds) ? inbounds : [inbounds];
        return Promise.all(list.map((inboundConfig) => {
            const validatedConfig = InputValidator.validateInboundConfig(inboundConfig);
            const body = new URLSearchParams({ data: JSON.stringify(validatedConfig) }).toString();
            return this._request('post', '/panel/api/inbounds/import', body, {
                'Content-Type': 'application/x-www-form-urlencoded'
            });
        }));
    }

    /**
     * Get last online time for clients
     */
    getLastOnline() {
        return this._v3OrV2(
            () => this._request('post', '/panel/api/clients/lastOnline'),
            () => this._request('post', '/panel/api/inbounds/lastOnline'));
    }

    // Clients
    /**
     * Add a client (raw passthrough — no unit conversion).
     * `clientConfig.settings` is sent to the panel exactly as given, so any `totalGB`
     * inside it must already be in BYTES (the panel stores this field in bytes despite
     * its name). For a GB input with automatic conversion, use `addClientWithCredentials`
     * or `addModernClient` instead. See issue #5 for background.
     * @param {ClientConfig} clientConfig
     */
    addClient(clientConfig) {
        // Validate client configuration for security
        const validatedConfig = InputValidator.validateClientConfig(clientConfig);
        return this._v2Only(
            () => this._request('post', '/panel/api/inbounds/addClient', validatedConfig),
            'use addModernClient');
    }

    deleteClient(inboundId, clientId) {
        return this._v2Only(
            () => this._request('post', `/panel/api/inbounds/${inboundId}/delClient/${clientId}`),
            'use deleteModernClient or detachClientFromInbounds');
    }

    /**
     * Update a client (raw passthrough — no unit conversion).
     * Same caveat as `addClient`: any `totalGB` inside `clientConfig.settings` must
     * already be in BYTES. Use `updateClientWithCredentials`/`updateModernClient` for
     * automatic GB->bytes conversion.
     * @param {string} clientId
     * @param {ClientConfig} clientConfig
     */
    updateClient(clientId, clientConfig) {
        // Validate client configuration for security
        const validatedConfig = InputValidator.validateClientConfig(clientConfig);
        return this._v2Only(
            () => this._request('post', `/panel/api/inbounds/updateClient/${clientId}`, validatedConfig),
            'use updateModernClient');
    }

    /**
     * Update client traffic limit and expiry by email (raw passthrough — no unit conversion).
     * @param {string} email - Client email
     * @param {Object} trafficConfig - Traffic configuration
     * @param {number} [trafficConfig.totalGB] - Data limit in BYTES, not gigabytes (the panel
     *   field is named totalGB but stores bytes). Convert yourself: `gbValue * 1024 ** 3`.
     * @param {number} [trafficConfig.expiryTime]
     */
    updateClientTraffic(email, trafficConfig) {
        return this._v2Only(
            () => this._request('post', `/panel/api/inbounds/updateClientTraffic/${email}`, trafficConfig),
            'use updateModernClient');
    }

    /**
     * Delete client by email
     * @param {number} inboundId - Inbound ID
     * @param {string} email - Client email
     */
    deleteClientByEmail(inboundId, email) {
        return this._v2Only(
            () => this._request('post', `/panel/api/inbounds/${inboundId}/delClientByEmail/${email}`),
            'use deleteModernClient or detachClientFromInbounds');
    }

    /**
     * Get traffic counters for a client by email.
     *
     * Tries the modern `/panel/api/clients/traffic/:email` route first
     * (3x-ui >= 2.x). Newer panel versions have removed the legacy
     * `/panel/api/inbounds/getClientTraffics/:email` route outright, so on a
     * 404 this falls back to that legacy route for panels old enough to
     * still serve it.
     */
    async getClientTrafficsByEmail(email) {
        try {
            return await this._request('get', `/panel/api/clients/traffic/${encodeURIComponent(email)}`);
        } catch (error) {
            if (error.response && error.response.status === 404) {
                return await this._request('get', `/panel/api/inbounds/getClientTraffics/${email}`);
            }
            throw error;
        }
    }

    /**
     * Get traffic counters for a client by its numeric traffic-row id.
     *
     * There is no modern equivalent of this route — newer 3x-ui panel
     * versions have removed `/panel/api/inbounds/getClientTrafficsById/:id`
     * outright, so this only works against panels old enough to still serve
     * it. Prefer {@link getClientTrafficsByEmail} on modern panels.
     */
    getClientTrafficsById(id) {
        return this._v2Only(
            () => this._request('get', `/panel/api/inbounds/getClientTrafficsById/${id}`),
            'use getClientTrafficsByEmail');
    }

    /**
     * Get the list of IP addresses recorded for a client.
     *
     * The legacy panel returns `obj` as a JSON-encoded string (e.g.
     * `'["1.2.3.4"]'`) rather than an actual array, unlike every other
     * list-returning endpoint. We parse it internally so callers get
     * `obj: string[]` directly. If the panel reports "No IP Record" (or any
     * non-array/unparseable value), `obj` is normalized to an empty array.
     *
     * @param {string} email - Client email
     * @returns {Promise<{success: boolean, msg: string, obj: string[]}>}
     */
    async getClientIps(email) {
        const response = await this._v3OrV2(
            () => this._request('post', `/panel/api/clients/ips/${encodeURIComponent(email)}`),
            () => this._request('post', `/panel/api/inbounds/clientIps/${email}`));
        return { ...response, obj: this._parseClientIps(response && response.obj) };
    }

    /**
     * Normalize the `obj` field returned by clientIps into a real array of IP
     * strings. The panel may return a JSON-encoded array string, an already
     * parsed array, or a placeholder message like "No IP Record".
     *
     * @param {*} obj - Raw `obj` value from the clientIps response
     * @returns {string[]} Parsed list of IP addresses (empty when none)
     */
    _parseClientIps(obj) {
        if (Array.isArray(obj)) {
            // v3 returns { ip, time, node } objects; v2 returns strings.
            return obj.map((entry) => (entry && typeof entry === 'object' ? entry.ip : entry));
        }
        if (typeof obj === 'string') {
            try {
                const parsed = JSON.parse(obj);
                return Array.isArray(parsed) ? parsed : [];
            } catch {
                return [];
            }
        }
        return [];
    }

    clearClientIps(email) {
        return this._v3OrV2(
            () => this._request('post', `/panel/api/clients/clearIps/${encodeURIComponent(email)}`),
            () => this._request('post', `/panel/api/inbounds/clearClientIps/${email}`));
    }

    // Traffic
    resetClientTraffic(inboundId, email) {
        return this._v3OrV2(
            () => this._request('post', `/panel/api/clients/resetTraffic/${encodeURIComponent(email)}`),
            () => this._request('post', `/panel/api/inbounds/${inboundId}/resetClientTraffic/${email}`));
    }

    resetAllTraffics() {
        return this._request('post', '/panel/api/inbounds/resetAllTraffics');
    }

    resetAllClientTraffics(inboundId) {
        return this._v2Only(
            () => this._request('post', `/panel/api/inbounds/resetAllClientTraffics/${inboundId}`),
            'use bulkResetTrafficModernClients');
    }

    deleteDepletedClients(inboundId) {
        return this._v2Only(
            () => this._request('post', `/panel/api/inbounds/delDepletedClients/${inboundId}`),
            'use deleteDepletedModernClients, which covers every inbound');
    }

    // System
    getOnlineClients() {
        return this._v3OrV2(
            () => this._request('post', '/panel/api/clients/onlines'),
            () => this._request('post', '/panel/api/inbounds/onlines'));
    }

    createBackup() {
        return this._v3OrV2(
            () => this._request('post', '/panel/api/backuptotgbot'),
            () => this._request('get', '/panel/api/inbounds/createbackup'));
    }

    /**
     * Trigger sending a backup to Telegram bot admins
     */
    backupToTgBot() {
        return this._request('post', '/panel/api/backuptotgbot');
    }

    // ===========================================
    // SERVER MANAGEMENT
    // ===========================================

    /**
     * Get server status (CPU, RAM, etc.)
     */
    getServerStatus() {
        return this._request('get', '/panel/api/server/status');
    }

    /**
     * Get CPU usage history
     * @param {number} bucket - Bucket size in seconds. Must be one of: 2, 30, 60, 120, 180, 300
     */
    getCPUHistory(bucket = 60) {
        return this._request('get', `/panel/api/server/cpuHistory/${encodeURIComponent(bucket)}`);
    }

    /**
     * Get current Xray version
     */
    getXrayVersion() {
        return this._request('get', '/panel/api/server/getXrayVersion');
    }

    /**
     * Get Xray config as JSON
     */
    getConfigJson() {
        return this._request('get', '/panel/api/server/getConfigJson');
    }

    /**
     * Download database
     * @returns {Promise<ModernApiResponse<string>>} `obj` is the raw SQLite database file
     *   content as a binary-safe string (starts with "SQLite format 3 ..."), not a Buffer.
     *   Pass it to `Buffer.from(obj, 'binary')` to get the actual file bytes back losslessly.
     */
    async getDb() {
        // The panel streams the raw SQLite file directly rather than wrapping it in
        // the standard {success, msg, obj} envelope every other endpoint uses, and the
        // response is arbitrary binary data - axios's default text decoding (UTF-8) is
        // lossy for that (confirmed: a real DB download came back 10 bytes short and
        // byte-different from the raw response). Force responseType: 'arraybuffer' to
        // get the exact bytes, then use latin1 ('binary'), which round-trips every byte
        // value 1:1, to produce the string this method's signature promises.
        const response = await this._request('get', '/panel/api/server/getDb', {}, {}, { responseType: 'arraybuffer' });
        if (Buffer.isBuffer(response) || response instanceof ArrayBuffer || ArrayBuffer.isView(response)) {
            const buf = Buffer.from(response);
            if (buf.length === 0) {
                throw new Error('getDb: Response missing database content');
            }
            return { success: true, msg: '', obj: buf.toString('binary') };
        }
        if (typeof response === 'string') {
            if (!response) {
                throw new Error('getDb: Response missing database content');
            }
            return { success: true, msg: '', obj: response };
        }
        // Defensive fallback in case some panel fork/version does wrap it.
        if (!response || typeof response !== 'object') {
            throw new Error('getDb: Invalid response format');
        }
        if (response.success === false) {
            throw new Error(`getDb failed: ${response.msg || 'Unknown error'}`);
        }
        if (!response.obj) {
            throw new Error('getDb: Response missing database content');
        }
        if (typeof response.obj !== 'string') {
            throw new Error(`getDb: Expected string content, got ${typeof response.obj}`);
        }
        return response;
    }

    /**
     * Stop Xray core service
     */
    stopXrayService() {
        return this._request('post', '/panel/api/server/stopXrayService');
    }

    /**
     * Restart Xray core service
     */
    restartXrayService() {
        return this._request('post', '/panel/api/server/restartXrayService');
    }

    /**
     * Install specific Xray version
     * @param {string} version - Version to install (e.g., "1.8.0")
     */
    installXray(version) {
        // Validate version parameter
        if (!version || typeof version !== 'string') {
            throw new Error('installXray: version must be a non-empty string');
        }
        if (version.toLowerCase() === 'latest') {
            throw new Error(
                'installXray: "latest" is not a valid version. ' +
                'Use client.getXrayVersion() to get available versions, ' +
                'then pass a specific version like "1.8.0"'
            );
        }
        return this._request('post', `/panel/api/server/installXray/${version}`);
    }

    /**
     * Get panel logs
     * @param {number} count - Number of logs to retrieve
     */
    getPanelLogs(count = 100) {
        return this._request('post', `/panel/api/server/logs/${count}`);
    }

    /**
     * Get Xray logs
     * @param {number} count - Number of logs to retrieve
     */
    getXrayLogs(count = 100) {
        return this._request('post', `/panel/api/server/xraylogs/${count}`);
    }

    /**
     * Update GeoIP/GeoSite files
     * @param {string} [fileName] - Specific file to update (optional)
     */
    updateGeofile(fileName) {
        const url = fileName
            ? `/panel/api/server/updateGeofile/${fileName}`
            : '/panel/api/server/updateGeofile';
        return this._request('post', url);
    }

    /**
     * Import database (destructive - replaces the panel's entire database).
     * @param {FormData} formData - FormData containing the database file
     */
    importDB(formData) {
        // Route through _request() (not a direct api.post) so this gets the
        // same X-CSRF-Token attachment, session recovery, and stale-session
        // retry as every other write - without it, this always failed with
        // a 403 on panels that require CSRF on non-GET requests. The
        // FormData's own multipart boundary Content-Type is passed as
        // extraHeaders so it overrides _request()'s default
        // "Content-Type: application/json" for POST bodies.
        const extraHeaders = typeof formData.getHeaders === 'function' ? formData.getHeaders() : {};
        return this._request('post', '/panel/api/server/importDB', formData, extraHeaders);
    }

    // ===========================================
    // SERVER-SIDE GENERATORS
    // ===========================================

    getNewUUID() {
        return this._request('get', '/panel/api/server/getNewUUID');
    }

    getNewX25519Cert() {
        return this._request('get', '/panel/api/server/getNewX25519Cert');
    }

    getNewmldsa65() {
        return this._request('get', '/panel/api/server/getNewmldsa65');
    }

    getNewmlkem768() {
        return this._request('get', '/panel/api/server/getNewmlkem768');
    }

    getNewVlessEnc() {
        return this._request('get', '/panel/api/server/getNewVlessEnc');
    }

    /**
     * Generate a new ECH (Encrypted Client Hello) certificate.
     * @param {string} [sni] - Optional SNI to embed in the generated certificate.
     *   Sent as `application/x-www-form-urlencoded` since the panel reads it via `c.PostForm`.
     * @returns {Promise<Object>} Generated ECH certificate data
     */
    getNewEchCert(sni) {
        const body = sni ? new URLSearchParams({ sni }).toString() : '';
        return this._request('post', '/panel/api/server/getNewEchCert', body, {
            'Content-Type': 'application/x-www-form-urlencoded'
        });
    }

    /**
     * Get the panel's configured web certificate/key file paths.
     * @returns {Promise<Object>} Web certificate file info
     */
    getWebCertFiles() {
        return this._request('get', '/panel/api/server/getWebCertFiles');
    }

    // ===========================================
    // PANEL SETTINGS
    // ===========================================

    /**
     * Get all panel settings
     */
    getAllSettings() {
        return this._request('post', '/panel/api/setting/all');
    }

    /**
     * Update panel settings
     * NOTE: The API requires ALL settings to be sent together, not just the changed ones.
     * This method automatically fetches current settings, applies your changes, and sends all.
     * @param {Object} updates - Settings to update (partial object, will be merged with current)
     * @returns {Promise} Response from /panel/api/setting/update
     */
    async updateSetting(updates) {
        if (!updates || typeof updates !== 'object') {
            throw new Error('updates must be an object');
        }

        // Fetch current settings
        const currentResponse = await this.getAllSettings();
        if (!currentResponse.success || !currentResponse.obj) {
            throw new Error('Failed to fetch current settings for merge');
        }

        // Merge updates with current settings (updates override current)
        const mergedSettings = {
            ...currentResponse.obj,
            ...updates
        };

        // Send all settings together
        return this._request('post', '/panel/api/setting/update', mergedSettings);
    }

    /**
     * Update admin username and password
     * ⚠️ CRITICAL: This endpoint changes your login credentials.
     * After a successful update, the internal client credentials are refreshed
     * and the session is re-authenticated with new credentials.
     * @param {string} oldUsername - Current username
     * @param {string} oldPassword - Current password
     * @param {string} newUsername - New username
     * @param {string} newPassword - New password
     */
    async updateUser(oldUsername, oldPassword, newUsername, newPassword) {
        const response = await this._request('post', '/panel/api/setting/updateUser', {
            oldUsername,
            oldPassword,
            newUsername,
            newPassword
        });

        if (response && response.success) {
            // Update internal credentials to match new credentials
            const oldUsername_ = this.username;
            this.username = newUsername;
            this.password = newPassword;

            // Clear old session from session manager
            if (this.sessionManager) {
                try {
                    await this.sessionManager.deleteSession(this.baseURL, oldUsername_);
                } catch (error) {
                    console.warn('[3xui-api-client] Could not delete old session:', error.message);
                }
            }

            // Re-authenticate with new credentials to ensure session is valid
            try {
                await this.login(true); // Force refresh with new credentials
            } catch (error) {
                // If login fails after credential change, restore old credentials and re-throw
                this.username = oldUsername;
                this.password = oldPassword;
                if (this.sessionManager) {
                    await this.sessionManager.deleteSession(this.baseURL, newUsername);
                }
                throw new Error(`Credential update succeeded but re-authentication failed: ${error.message}`, { cause: error });
            }
        }

        return response;
    }

    /**
     * Restart the panel
     */
    restartPanel() {
        return this._request('post', '/panel/api/setting/restartPanel');
    }

    /**
     * Get default settings
     */
    getDefaultSettings() {
        return this._request('post', '/panel/api/setting/defaultSettings');
    }

    /**
     * Get default Xray JSON config
     */
    getDefaultJsonConfig() {
        return this._request('get', '/panel/api/setting/getDefaultJsonConfig');
    }

    // ===========================================
    // XRAY CONFIGURATION
    // ===========================================

    /**
     * Get Xray configuration
     */
    getXrayConfig() {
        return this._request('post', '/panel/api/xray/');
    }

    /**
     * Update Xray configuration
     * @param {string|object} config - Xray configuration content (JSON string or object)
     */
    updateXrayConfig(config) {
        // Parse JSON string to object before sending
        if (typeof config === 'string') {
            try {
                config = JSON.parse(config);
            } catch (error) {
                throw new Error(`updateXrayConfig: Invalid JSON: ${error.message}`, { cause: error });
            }
        }
        // Validate it's an object
        if (!config || typeof config !== 'object') {
            throw new Error('updateXrayConfig: config must be a valid JSON object or string');
        }
        return this._request('post', '/panel/api/xray/update', { content: JSON.stringify(config) });
    }

    /**
     * Manage WARP
     * @param {string} action - Action to perform (data, del, config, reg, changeIp, license, interval)
     * @param {Object} [data] - Additional data for the action
     */
    manageWarp(action, data = {}) {
        return this._request('post', `/panel/api/xray/warp/${action}`, data);
    }

    /**
     * Test connectivity through an outbound configuration.
     *
     * Sent as `application/x-www-form-urlencoded`, not JSON - a JSON body
     * always fails with "outbound parameter is required" regardless of
     * field name or nesting tried. The `outbound` field must be the
     * JSON-stringified outbound object.
     *
     * `freedom`/`blackhole`-type outbounds cannot be tested (nothing to
     * dial through) - the panel returns `success: false` with a clear
     * `error` message for those, which is expected, not a request failure.
     * @param {Object|string} outbound - Outbound config object (or its JSON string)
     * @param {Object} [options]
     * @param {Array<Object>} [options.allOutbounds] - Full outbounds list, to resolve
     *   `sockopt.dialerProxy` dependencies between outbounds. Field name inferred from
     *   the endpoint's own description ("optionally all outbounds") - not confirmed
     *   against a config that actually needs it.
     * @param {string} [options.mode] - Test mode flag (panel-defined; observed value: 'http')
     * @returns {Promise<Object>} `{ tag, success, delay, error, mode }`
     */
    testOutbound(outbound, options = {}) {
        const params = new URLSearchParams();
        params.append('outbound', typeof outbound === 'string' ? outbound : JSON.stringify(outbound));
        if (options.allOutbounds) {
            params.append('outbounds', JSON.stringify(options.allOutbounds));
        }
        if (options.mode) {
            params.append('mode', options.mode);
        }
        return this._request('post', '/panel/api/xray/testOutbound', params.toString(), {
            'Content-Type': 'application/x-www-form-urlencoded'
        });
    }

    /**
     * Get outbound traffic statistics
     */
    getOutboundsTraffic() {
        return this._request('get', '/panel/api/xray/getOutboundsTraffic');
    }

    /**
     * Reset outbound traffic statistics
     */
    resetOutboundsTraffic() {
        return this._request('post', '/panel/api/xray/resetOutboundsTraffic');
    }

    /**
     * Get Xray execution result
     */
    getXrayResult() {
        return this._request('get', '/panel/api/xray/getXrayResult');
    }

    // --- Request encoding ---

    /** Form or query text from the defined values; arrays repeat the key. */
    _encodeParams(params = {}) {
        const out = new URLSearchParams();
        for (const [key, value] of Object.entries(params)) {
            if (value === undefined || value === null) {
                continue;
            }
            for (const item of [].concat(value)) {
                out.append(key, typeof item === 'object' ? JSON.stringify(item) : String(item));
            }
        }
        return out.toString();
    }

    /** '?a=1' for the defined values, or nothing. */
    _query(params) {
        const text = this._encodeParams(params);
        return text ? `?${text}` : '';
    }

    /** For panel routes that read form values rather than JSON. */
    _postForm(path, fields) {
        return this._request('post', path, this._encodeParams(fields), {
            'Content-Type': 'application/x-www-form-urlencoded'
        });
    }

    // --- Client and inbound routes (3x-ui v3) ---

    /** Traffic counters of all inbounds, optionally since a revision */
    getInboundTrafficSnapshot(revision) {
        return this._request('get', `/panel/api/inbounds/trafficSnapshot${this._query({ revision })}`);
    }

    /** Inbounds without client details */
    getInboundsSlim() {
        return this._request('get', '/panel/api/inbounds/list/slim');
    }

    /** Inbound choices for pickers */
    getInboundOptions() {
        return this._request('get', '/panel/api/inbounds/options');
    }

    /** Whether the host can run AmneziaWG in the kernel */
    getAmneziaWgKernelReadiness() {
        return this._request('get', '/panel/api/inbounds/amneziawgKernelReadiness');
    }

    /** Share links of every client */
    getAllInboundLinks() {
        return this._request('get', '/panel/api/inbounds/allLinks');
    }

    /** Delete several inbounds */
    bulkDeleteInbounds(ids) {
        return this._request('post', '/panel/api/inbounds/bulkDel', { ids });
    }

    /** Enable or disable an inbound */
    setInboundEnable(id, enable) {
        return this._request('post', `/panel/api/inbounds/setEnable/${encodeURIComponent(id)}`, { enable });
    }

    /** Set an inbound's position in subscriptions */
    setInboundSubSortIndex(id, subSortIndex) {
        return this._request('post', `/panel/api/inbounds/${encodeURIComponent(id)}/subSortIndex`, { subSortIndex });
    }

    /** Zero an inbound's traffic counters */
    resetInboundTraffic(id) {
        return this._request('post', `/panel/api/inbounds/${encodeURIComponent(id)}/resetTraffic`);
    }

    /** Delete every client of an inbound */
    deleteAllInboundClients(id) {
        return this._request('post', `/panel/api/inbounds/${encodeURIComponent(id)}/delAllClients`);
    }

    /** Accept traffic totals from a master panel (node sync) */
    pushClientTraffics(data) {
        return this._request('post', '/panel/api/inbounds/pushClientTraffics', data);
    }

    /** Fallback rules of an inbound */
    getInboundFallbacks(id) {
        return this._request('get', `/panel/api/inbounds/${encodeURIComponent(id)}/fallbacks`);
    }

    /** Replace an inbound's fallback rules */
    setInboundFallbacks(id, fallbacks) {
        return this._request('post', `/panel/api/inbounds/${encodeURIComponent(id)}/fallbacks`, { fallbacks });
    }

    /** Clients that can be attached to inbounds; needs sourceId or inboundIds (also search, group, page) */
    getAttachCandidates(params = {}) {
        return this._request('get', `/panel/api/clients/attachCandidates${this._query(params)}`);
    }

    /** One client, for emails that do not fit in a path */
    getClientByQuery(email) {
        return this._request('get', `/panel/api/clients/get${this._query({ email })}`);
    }

    /** Clients with a subscription ID */
    getClientsBySubId(subId) {
        return this._request('get', `/panel/api/clients/get/subId/${encodeURIComponent(subId)}`);
    }

    /** Clients with a Telegram ID */
    getClientsByTgId(tgId) {
        return this._request('get', `/panel/api/clients/get/tgId/${encodeURIComponent(tgId)}`);
    }

    /** When a renewal schedule would next apply */
    previewClientRenewal(data) {
        return this._request('post', '/panel/api/clients/renewalPreview', data);
    }

    /** Update a client whose email does not fit in a path */
    updateModernClientByQuery(email, data, options = {}) {
        return this._request('post', `/panel/api/clients/update${this._query({ email, inboundIds: options.inboundIds })}`, data);
    }

    /** Delete a client whose email does not fit in a path */
    deleteModernClientByQuery(email, options = {}) {
        return this._request('post', `/panel/api/clients/del${this._query({ email, keepTraffic: options.keepTraffic ? 1 : undefined })}`);
    }

    /** Replace a client's external links and subscriptions */
    setClientExternalLinks(email, externalLinks) {
        return this._request('post', `/panel/api/clients/${encodeURIComponent(email)}/externalLinks`, { externalLinks });
    }

    /** A client's WireGuard devices */
    getWireguardDevices(email) {
        return this._request('get', `/panel/api/clients/wireguardDevices${this._query({ email })}`);
    }

    /** Add a WireGuard device */
    addWireguardDevice(email, data) {
        return this._request('post', `/panel/api/clients/wireguardDevices${this._query({ email })}`, data);
    }

    /** Set how many WireGuard devices a client may have */
    setWireguardDeviceLimit(email, limit) {
        return this._request('put', `/panel/api/clients/wireguardDevices/limit${this._query({ email })}`, { limit });
    }

    /** Rename or enable a WireGuard device */
    updateWireguardDevice(email, deviceId, data) {
        return this._request('patch', `/panel/api/clients/wireguardDevices/${encodeURIComponent(deviceId)}${this._query({ email })}`, data);
    }

    /** Delete a WireGuard device */
    deleteWireguardDevice(email, deviceId) {
        return this._request('delete', `/panel/api/clients/wireguardDevices/${encodeURIComponent(deviceId)}${this._query({ email })}`);
    }

    /** Delete clients attached to no inbound */
    deleteOrphanClients() {
        return this._request('post', '/panel/api/clients/delOrphans');
    }

    /** Every client with credentials, in the form importClients takes */
    exportClients() {
        return this._request('get', '/panel/api/clients/export');
    }

    /** Create clients from an exportClients result */
    importClients(items) {
        return this._request('post', '/panel/api/clients/import', { data: typeof items === 'string' ? items : JSON.stringify(items) });
    }

    /** Enable several clients */
    bulkEnableModernClients(emails) {
        return this._request('post', '/panel/api/clients/bulkEnable', { emails });
    }

    /** Disable several clients */
    bulkDisableModernClients(emails) {
        return this._request('post', '/panel/api/clients/bulkDisable', { emails });
    }

    /** Progress of a background bulk attach */
    getBulkAttachStatus(id) {
        return this._request('get', `/panel/api/clients/bulkAttach/${encodeURIComponent(id)}`);
    }

    /** Limit a client group to host groups */
    setGroupHosts(name, hostGroupIds) {
        return this._request('post', `/panel/api/clients/groups/${encodeURIComponent(name)}/hosts`, { hostGroupIds });
    }

    /** Zero the traffic of a group */
    resetGroupTraffic(name) {
        return this._request('post', '/panel/api/clients/groups/resetTraffic', { name });
    }

    /** A client's registered devices */
    getClientHwids(email) {
        return this._request('post', `/panel/api/clients/hwids/${encodeURIComponent(email)}`);
    }

    /** Forget all unblocked devices */
    clearClientHwids(email) {
        return this._request('delete', `/panel/api/clients/hwids/${encodeURIComponent(email)}`);
    }

    /** Remove one unblocked device */
    deleteClientHwid(email, hwidId) {
        return this._request('delete', `/panel/api/clients/hwids/${encodeURIComponent(email)}/${encodeURIComponent(hwidId)}`);
    }

    /** Block or unblock a device */
    setClientHwidBlocked(email, hwidId, blocked) {
        return this._request('post', `/panel/api/clients/hwids/${encodeURIComponent(email)}/${encodeURIComponent(hwidId)}/block`, { blocked });
    }

    /** Online clients per node */
    getOnlinesByGuid() {
        return this._request('post', '/panel/api/clients/onlinesByGuid');
    }

    /** Client IPs per node */
    getClientIpsByGuid() {
        return this._request('post', '/panel/api/clients/clientIpsByGuid');
    }

    /** Inbounds with active clients, per node */
    getActiveInbounds() {
        return this._request('post', '/panel/api/clients/activeInbounds');
    }

    /** A client's usage history */
    getClientUsageHistory(email) {
        return this._request('get', `/panel/api/clients/usageHistory/${encodeURIComponent(email)}`);
    }

    /** Happ subscription link for a client (by numeric ID) */
    generateHappLink(clientId) {
        return this._request('post', `/panel/api/clients/happLink/${encodeURIComponent(clientId)}`);
    }

    // --- Hosts, nodes, settings and API tokens (3x-ui v3) ---

    /** Host groups of all inbounds */
    getHosts() {
        return this._request('get', '/panel/api/hosts/list');
    }

    /** Every host row with its numeric ID */
    getHostsRaw() {
        return this._request('get', '/panel/api/hosts/raw');
    }

    /** One host group */
    getHostGroup(groupId) {
        return this._request('get', `/panel/api/hosts/get/${encodeURIComponent(groupId)}`);
    }

    /** Host groups of an inbound */
    getInboundHosts(inboundId) {
        return this._request('get', `/panel/api/hosts/byInbound/${encodeURIComponent(inboundId)}`);
    }

    /** Tags used by hosts */
    getHostTags() {
        return this._request('get', '/panel/api/hosts/tags');
    }

    /** Add a host group */
    addHostGroup(data) {
        return this._request('post', '/panel/api/hosts/add', data);
    }

    /** Replace a host group */
    updateHostGroup(groupId, data) {
        return this._request('post', `/panel/api/hosts/update/${encodeURIComponent(groupId)}`, data);
    }

    /** Delete a host group */
    deleteHostGroup(groupId) {
        return this._request('post', `/panel/api/hosts/del/${encodeURIComponent(groupId)}`);
    }

    /** Enable or disable a host group */
    setHostGroupEnable(groupId, enable) {
        return this._request('post', `/panel/api/hosts/setEnable/${encodeURIComponent(groupId)}`, { enable });
    }

    /** Set the order of host groups */
    reorderHostGroups(ids) {
        return this._request('post', '/panel/api/hosts/reorder', { ids });
    }

    /** Add a host group to several inbounds */
    bulkAddHostGroups(data) {
        return this._request('post', '/panel/api/hosts/bulk/add', data);
    }

    /** Enable or disable several host groups */
    bulkSetHostGroupsEnable(ids, enable) {
        return this._request('post', '/panel/api/hosts/bulk/setEnable', { ids, enable });
    }

    /** Delete several host groups */
    bulkDeleteHostGroups(ids) {
        return this._request('post', '/panel/api/hosts/bulk/del', { ids });
    }

    /** This panel's mTLS certificate authority */
    getNodeMtlsCa() {
        return this._request('post', '/panel/api/nodes/mtls/ca');
    }

    /** Trust a master panel's certificate authority */
    trustNodeMtlsCa(caCert) {
        return this._request('post', '/panel/api/nodes/mtls/trustCA', { caCert });
    }

    /** Reload the mTLS client certificate */
    reloadNodeMtlsClient() {
        return this._request('post', '/panel/api/nodes/mtls/reloadClient');
    }

    /** Web certificate paths on a node */
    getNodeWebCert(id) {
        return this._request('get', `/panel/api/nodes/webCert/${encodeURIComponent(id)}`);
    }

    /** Certificate fingerprint of a node */
    getNodeCertFingerprint(data) {
        return this._request('post', '/panel/api/nodes/certFingerprint', data);
    }

    /** Inbounds of a node from its connection details */
    getRemoteNodeInbounds(data) {
        return this._request('post', '/panel/api/nodes/inbounds', data);
    }

    /** Restart Xray on a node */
    restartNodeXray(id) {
        return this._request('post', `/panel/api/nodes/restartXray/${encodeURIComponent(id)}`);
    }

    /** Restart a node's panel */
    restartNodePanel(id) {
        return this._request('post', `/panel/api/nodes/restartPanel/${encodeURIComponent(id)}`);
    }

    /** Update the panel on several nodes */
    updateNodePanels(ids, dev = false) {
        return this._request('post', '/panel/api/nodes/updatePanel', { ids, dev });
    }

    /** Shipped default settings */
    getFactoryDefaultSettings() {
        return this._request('post', '/panel/api/setting/factoryDefaults');
    }

    /** Check a regular expression the way the panel reads it */
    validateRegex(regex) {
        return this._request('post', '/panel/api/setting/validateRegex', { regex });
    }

    /** Test the saved SMTP settings */
    testSmtp() {
        return this._request('post', '/panel/api/setting/testSmtp');
    }

    /** Send a test Telegram message */
    testTelegramBot() {
        return this._request('post', '/panel/api/setting/testTgBot');
    }

    /** What the configured bot can do */
    getTelegramBotCapabilities() {
        return this._request('post', '/panel/api/setting/tgBotCapabilities');
    }

    /** Send a test Discord message */
    testDiscordBot() {
        return this._request('post', '/panel/api/setting/testDiscord');
    }

    /** Send a test WeChat notification */
    testWechat() {
        return this._request('post', '/panel/api/setting/testWechat');
    }

    /** API tokens, without their values */
    getApiTokens() {
        return this._request('get', '/panel/api/setting/apiTokens');
    }

    /** Create an API token; its value is returned only once */
    createApiToken(data) {
        return this._request('post', '/panel/api/setting/apiTokens/create', data);
    }

    /** Delete an API token */
    deleteApiToken(id, expectedScope) {
        return this._request('post', `/panel/api/setting/apiTokens/delete/${encodeURIComponent(id)}`, { expectedScope });
    }

    /** Enable or disable an API token */
    setApiTokenEnabled(id, enabled, expectedScope) {
        return this._request('post', `/panel/api/setting/apiTokens/setEnabled/${encodeURIComponent(id)}`, { enabled, expectedScope });
    }

    /** A route that answers with a file, or with a JSON refusal. */
    async _getBinary(path) {
        const response = await this._request('get', path, {}, {}, { responseType: 'arraybuffer' });
        const data = Buffer.from(response);
        if (data.length === 0 || data.subarray(0, 1).toString() === '{') {
            throw new Error(`The panel did not return a file: ${data.toString().slice(0, 200)}`);
        }
        return data;
    }

    // --- Xray, balancers and server routes (3x-ui v3) ---

    /** The shipped Xray config template */
    getXrayDefaultJsonConfig() {
        return this._request('get', '/panel/api/xray/getDefaultJsonConfig');
    }

    /** NordVPN outbound actions (countries, servers, reg, data, del) */
    manageNord(action, data = {}) {
        return this._postForm(`/panel/api/xray/nord/${encodeURIComponent(action)}`, data);
    }

    /** Private Internet Access outbound actions */
    managePia(action, data = {}) {
        return this._postForm(`/panel/api/xray/pia/${encodeURIComponent(action)}`, data);
    }

    /** Probe several outbounds at once */
    testOutbounds(outbounds, options = {}) {
        return this._postForm('/panel/api/xray/testOutbounds', {
            outbounds: JSON.stringify(outbounds),
            allOutbounds: options.allOutbounds && JSON.stringify(options.allOutbounds),
            mode: options.mode
        });
    }

    /** Live state of routing balancers */
    getBalancerStatus(tags) {
        return this._postForm('/panel/api/xray/balancerStatus', { tags: [].concat(tags).join(',') });
    }

    /** Force a balancer to one outbound; an empty target clears it */
    setBalancerOverride(tag, target) {
        return this._postForm('/panel/api/xray/balancerOverride', { tag, target });
    }

    /** Which outbound the router would pick */
    testRoute(connection) {
        return this._postForm('/panel/api/xray/routeTest', connection);
    }

    /** Geo databases on the panel host */
    getGeodataFiles() {
        return this._request('get', '/panel/api/xray/geodata/files');
    }

    /** Categories in a geo database */
    getGeodataCategories(params) {
        return this._request('get', `/panel/api/xray/geodata/categories${this._query(params)}`);
    }

    /** Rules in a geo category */
    getGeodataEntries(params) {
        return this._request('get', `/panel/api/xray/geodata/entries${this._query(params)}`);
    }

    /** Routing tokens that do not resolve */
    validateGeodata(tokens, kind) {
        return this._postForm('/panel/api/xray/geodata/validate', { tokens: [].concat(tokens).join(','), kind });
    }

    /** Subscriptions that supply outbounds */
    getOutboundSubscriptions() {
        return this._request('get', '/panel/api/xray/outbound-subs');
    }

    /** Add an outbound subscription */
    addOutboundSubscription(data) {
        return this._postForm('/panel/api/xray/outbound-subs', data);
    }

    /** Replace an outbound subscription */
    updateOutboundSubscription(id, data) {
        return this._postForm(`/panel/api/xray/outbound-subs/${encodeURIComponent(id)}`, data);
    }

    /** Delete an outbound subscription */
    deleteOutboundSubscription(id) {
        return this._request('delete', `/panel/api/xray/outbound-subs/${encodeURIComponent(id)}`);
    }

    /** Fetch a subscription again */
    refreshOutboundSubscription(id) {
        return this._request('post', `/panel/api/xray/outbound-subs/${encodeURIComponent(id)}/refresh`);
    }

    /** Change a subscription's priority */
    moveOutboundSubscription(id, direction) {
        return this._postForm(`/panel/api/xray/outbound-subs/${encodeURIComponent(id)}/move`, { dir: direction });
    }

    /** Preview a subscription URL without saving */
    parseOutboundSubscription(data) {
        return this._postForm('/panel/api/xray/outbound-subs/parse', data);
    }

    /** Balancers added to client subscriptions */
    getSubBalancers() {
        return this._request('get', '/panel/api/sub-balancers');
    }

    /** Add a subscription balancer */
    addSubBalancer(data) {
        return this._postForm('/panel/api/sub-balancers', data);
    }

    /** Replace a subscription balancer */
    updateSubBalancer(id, data) {
        return this._postForm(`/panel/api/sub-balancers/${encodeURIComponent(id)}`, data);
    }

    /** Delete a subscription balancer */
    deleteSubBalancer(id) {
        return this._request('delete', `/panel/api/sub-balancers/${encodeURIComponent(id)}`);
    }

    /** Watched REALITY inbounds */
    getRealityWatches() {
        return this._request('get', '/panel/api/realityWatch/list');
    }

    /** Watch state of one inbound */
    getRealityWatch(inboundId) {
        return this._request('get', `/panel/api/realityWatch/status/${encodeURIComponent(inboundId)}`);
    }

    /** Set spare targets and automatic replacement */
    saveRealityWatch(inboundId, data) {
        return this._request('post', `/panel/api/realityWatch/save/${encodeURIComponent(inboundId)}`, data);
    }

    /** Move an inbound to another target */
    switchRealityTarget(inboundId, target) {
        return this._request('post', `/panel/api/realityWatch/switch/${encodeURIComponent(inboundId)}`, { target });
    }

    /** Check a REALITY target with a real connection */
    testRealityTarget(target) {
        return this._request('post', '/panel/api/realityWatch/test', { target });
    }

    /** The panel's OpenAPI description */
    getOpenApiSpec() {
        return this._request('get', '/panel/api/openapi.json');
    }

    /** Fail2ban state */
    getFail2banStatus() {
        return this._request('get', '/panel/api/server/fail2banStatus');
    }

    /** Network interfaces of the host */
    getNetworkInterfaces() {
        return this._request('get', '/panel/api/server/networkInterfaces');
    }

    /** History of a host metric */
    getMetricHistory(metric, bucket) {
        return this._request('get', `/panel/api/server/history/${encodeURIComponent(metric)}/${encodeURIComponent(bucket)}`);
    }

    /** History of the overview metrics */
    getOverviewHistory(bucket) {
        return this._request('get', `/panel/api/server/overviewHistory/${encodeURIComponent(bucket)}`);
    }

    /** Whether Xray metrics are available */
    getXrayMetricsState() {
        return this._request('get', '/panel/api/server/xrayMetricsState');
    }

    /** History of an Xray metric */
    getXrayMetricsHistory(metric, bucket) {
        return this._request('get', `/panel/api/server/xrayMetricsHistory/${encodeURIComponent(metric)}/${encodeURIComponent(bucket)}`);
    }

    /** Outbound health from the Xray observatory */
    getXrayObservatory() {
        return this._request('get', '/panel/api/server/xrayObservatory');
    }

    /** Health history of one outbound */
    getXrayObservatoryHistory(tag, bucket) {
        return this._request('get', `/panel/api/server/xrayObservatoryHistory/${encodeURIComponent(tag)}/${encodeURIComponent(bucket)}`);
    }

    /** Whether a newer panel release exists */
    getPanelUpdateInfo() {
        return this._request('get', '/panel/api/server/getPanelUpdateInfo');
    }

    /** How the last panel update went */
    getPanelUpdateStatus() {
        return this._request('get', '/panel/api/server/getUpdateStatus');
    }

    /** Download the database in the other database format */
    getMigrationFile() {
        return this._getBinary('/panel/api/server/getMigration');
    }

    /** Nodes below this panel */
    getNodeDescendants() {
        return this._request('get', '/panel/api/server/descendants');
    }

    /** Update and restart the panel */
    updatePanel(dev = false) {
        return this._postForm('/panel/api/server/updatePanel', { dev });
    }

    /** Choose stable or dev panel updates */
    setUpdateChannel(dev) {
        return this._postForm('/panel/api/server/setUpdateChannel', { dev });
    }

    /** AmneziaWG log lines */
    getAmneziaWgLogs(count, filter) {
        return this._postForm(`/panel/api/server/amneziawglogs/${encodeURIComponent(count)}`, { filter });
    }

    /** SHA-256 of a certificate file or content */
    getCertHash(source) {
        return this._postForm('/panel/api/server/getCertHash', source);
    }

    /** SHA-256 of a live server's certificate */
    getRemoteCertHash(server, allowPrivate) {
        return this._postForm('/panel/api/server/getRemoteCertHash', { server, allowPrivate });
    }

    /** Probe one REALITY target */
    scanRealityTarget(data) {
        return this._postForm('/panel/api/server/scanRealityTarget', data);
    }

    /** Probe and rank REALITY targets */
    scanRealityTargets(targets) {
        return this._postForm('/panel/api/server/scanRealityTargets', { targets: [].concat(targets).join(',') });
    }

    /** All recorded client IPs (node sync) */
    getServerClientIps() {
        return this._request('get', '/panel/api/server/clientIps');
    }

    /** Merge client IPs from another panel (node sync) */
    mergeServerClientIps(ips) {
        return this._request('post', '/panel/api/server/clientIps', ips);
    }

    // Security Methods

    /**
     * Get security statistics and monitoring data
     * @returns {Object} Security statistics
     */
    getSecurityStats() {
        return this.securityMonitor.getStats();
    }

    /**
     * Clear blocked IPs (admin function)
     */
    clearBlockedIPs() {
        this.securityMonitor.clearBlockedIPs();
    }

    /**
     * Validate credential strength
     * @param {string} credential - Credential to validate
     * @param {string} type - Type of credential
     * @returns {Object} Validation result
     */
    validateCredentialStrength(credential, type) {
        return CredentialSecurity.validateCredentialStrength(credential, type);
    }

    /**
     * Generate secure session token
     * @returns {string} Secure session token
     */
    generateSecureToken() {
        return CredentialSecurity.generateSessionToken();
    }

    /**
     * Enable development mode for detailed error messages
     * @param {boolean} enabled - Whether to enable development mode
     */
    setDevelopmentMode(enabled) {
        this.isDevelopment = enabled;
    }
}

// Export static methods for standalone use
ThreeXUI.CredentialGenerator = CredentialGenerator;
ThreeXUI.SessionManager = SessionManager;
ThreeXUI.createSessionManager = createSessionManager;

module.exports = ThreeXUI;

// Define lazy getters to avoid circular dependencies
Object.defineProperties(module.exports, {
    // Web middleware helpers
    createExpressMiddleware: {
        enumerable: true,
        get: () => require('./src/middleware/WebMiddleware').createExpressMiddleware
    },
    withThreeXUI: {
        enumerable: true,
        get: () => require('./src/middleware/WebMiddleware').withThreeXUI
    },
    createReactHook: {
        enumerable: true,
        get: () => require('./src/middleware/WebMiddleware').createReactHook
    },
    createNextjsRoutes: {
        enumerable: true,
        get: () => require('./src/middleware/WebMiddleware').createNextjsRoutes
    },
    SessionConfig: {
        enumerable: true,
        get: () => require('./src/middleware/WebMiddleware').SessionConfig
    },
    // Protocol builders
    ProtocolBuilder: {
        enumerable: true,
        get: () => require('./src/builders/ProtocolBuilders').ProtocolBuilder
    },
    VLESSBuilder: {
        enumerable: true,
        get: () => require('./src/builders/ProtocolBuilders').VLESSBuilder
    },
    VMESSBuilder: {
        enumerable: true,
        get: () => require('./src/builders/ProtocolBuilders').VMESSBuilder
    },
    TrojanBuilder: {
        enumerable: true,
        get: () => require('./src/builders/ProtocolBuilders').TrojanBuilder
    },
    ShadowsocksBuilder: {
        enumerable: true,
        get: () => require('./src/builders/ProtocolBuilders').ShadowsocksBuilder
    },
    WireGuardBuilder: {
        enumerable: true,
        get: () => require('./src/builders/ProtocolBuilders').WireGuardBuilder
    },
    BaseBuilder: {
        enumerable: true,
        get: () => require('./src/builders/ProtocolBuilders').BaseBuilder
    },
    // Security helpers
    SecurityEnhancer: {
        enumerable: true,
        get: () => require('./src/security/SecurityEnhancer')
    }
});