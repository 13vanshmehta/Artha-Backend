import "@nestjs/common";
import "@nestjs/config";
import "@nestjs/core";
import "@nestjs/jwt";
import "@nestjs/platform-express";
import "@nestjs/swagger";
import "@nestjs/throttler";
import "@prisma/client";
import "argon2";
import "class-transformer";
import "class-validator";
import "express";
import "google-auth-library";
import "jose";
import "nodemailer";
import "rxjs/operators";
import { createRequire as __createRequire } from 'node:module';
const require = __createRequire(import.meta.url);
var __create = Object.create;
var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __getProtoOf = Object.getPrototypeOf;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __require = /* @__PURE__ */ ((x) => typeof require !== "undefined" ? require : typeof Proxy !== "undefined" ? new Proxy(x, {
  get: (a, b) => (typeof require !== "undefined" ? require : a)[b]
}) : x)(function(x) {
  if (typeof require !== "undefined") return require.apply(this, arguments);
  throw Error('Dynamic require of "' + x + '" is not supported');
});
var __commonJS = (cb, mod) => function __require2() {
  try {
    return mod || (0, cb[__getOwnPropNames(cb)[0]])((mod = { exports: {} }).exports, mod), mod.exports;
  } catch (e) {
    throw mod = 0, e;
  }
};
var __copyProps = (to, from, except, desc) => {
  if (from && typeof from === "object" || typeof from === "function") {
    for (let key of __getOwnPropNames(from))
      if (!__hasOwnProp.call(to, key) && key !== except)
        __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
  }
  return to;
};
var __toESM = (mod, isNodeMode, target) => (target = mod != null ? __create(__getProtoOf(mod)) : {}, __copyProps(
  // If the importer is in node compatibility mode or this is not an ESM
  // file that has been converted to a CommonJS file using a Babel-
  // compatible transform (i.e. "__esModule" has not been set), then set
  // "default" to the CommonJS "module.exports" for node compatibility.
  isNodeMode || !mod || !mod.__esModule ? __defProp(target, "default", { value: mod, enumerable: true }) : target,
  mod
));

// dist/common/cache/cache.service.js
var require_cache_service = __commonJS({
  "dist/common/cache/cache.service.js"(exports) {
    "use strict";
    var __decorate = exports && exports.__decorate || function(decorators, target, key, desc) {
      var c = arguments.length, r = c < 3 ? target : desc === null ? desc = Object.getOwnPropertyDescriptor(target, key) : desc, d;
      if (typeof Reflect === "object" && typeof Reflect.decorate === "function") r = Reflect.decorate(decorators, target, key, desc);
      else for (var i = decorators.length - 1; i >= 0; i--) if (d = decorators[i]) r = (c < 3 ? d(r) : c > 3 ? d(target, key, r) : d(target, key)) || r;
      return c > 3 && r && Object.defineProperty(target, key, r), r;
    };
    var __metadata = exports && exports.__metadata || function(k, v) {
      if (typeof Reflect === "object" && typeof Reflect.metadata === "function") return Reflect.metadata(k, v);
    };
    var CacheService_1;
    Object.defineProperty(exports, "__esModule", { value: true });
    exports.CacheService = void 0;
    var common_1 = __require("@nestjs/common");
    var config_1 = __require("@nestjs/config");
    var CacheService = CacheService_1 = class CacheService {
      configService;
      logger = new common_1.Logger(CacheService_1.name);
      memoryStore = /* @__PURE__ */ new Map();
      cleanupInterval = null;
      isRedisActive = false;
      constructor(configService) {
        this.configService = configService;
      }
      onModuleInit() {
        this.cleanupInterval = setInterval(() => {
          const now = Date.now();
          for (const [key, entry] of this.memoryStore.entries()) {
            if (entry.expiresAt !== null && entry.expiresAt <= now) {
              this.memoryStore.delete(key);
            }
          }
        }, 6e4);
        const nodeEnv = this.configService.get("NODE_ENV", { infer: true });
        this.logger.log(`CacheService initialized (Tier: ${this.isRedisActive ? "Distributed Redis" : "Resilient In-Memory Fallback"}, Env: ${nodeEnv})`);
      }
      onModuleDestroy() {
        if (this.cleanupInterval) {
          clearInterval(this.cleanupInterval);
          this.cleanupInterval = null;
        }
        this.memoryStore.clear();
      }
      async get(key) {
        const entry = this.memoryStore.get(key);
        if (!entry)
          return null;
        if (entry.expiresAt !== null && entry.expiresAt <= Date.now()) {
          this.memoryStore.delete(key);
          return null;
        }
        return entry.value;
      }
      async set(key, value, ttlSeconds) {
        const expiresAt = ttlSeconds && ttlSeconds > 0 ? Date.now() + ttlSeconds * 1e3 : null;
        this.memoryStore.set(key, { value, expiresAt });
      }
      async del(key) {
        this.memoryStore.delete(key);
      }
      async has(key) {
        const val = await this.get(key);
        return val !== null;
      }
      async clear() {
        this.memoryStore.clear();
      }
      isRedisConnected() {
        return this.isRedisActive;
      }
    };
    exports.CacheService = CacheService;
    exports.CacheService = CacheService = CacheService_1 = __decorate([
      (0, common_1.Injectable)(),
      __metadata("design:paramtypes", [config_1.ConfigService])
    ], CacheService);
  }
});

// dist/prisma/prisma.service.js
var require_prisma_service = __commonJS({
  "dist/prisma/prisma.service.js"(exports) {
    "use strict";
    var __decorate = exports && exports.__decorate || function(decorators, target, key, desc) {
      var c = arguments.length, r = c < 3 ? target : desc === null ? desc = Object.getOwnPropertyDescriptor(target, key) : desc, d;
      if (typeof Reflect === "object" && typeof Reflect.decorate === "function") r = Reflect.decorate(decorators, target, key, desc);
      else for (var i = decorators.length - 1; i >= 0; i--) if (d = decorators[i]) r = (c < 3 ? d(r) : c > 3 ? d(target, key, r) : d(target, key)) || r;
      return c > 3 && r && Object.defineProperty(target, key, r), r;
    };
    var __metadata = exports && exports.__metadata || function(k, v) {
      if (typeof Reflect === "object" && typeof Reflect.metadata === "function") return Reflect.metadata(k, v);
    };
    var PrismaService_1;
    Object.defineProperty(exports, "__esModule", { value: true });
    exports.PrismaService = void 0;
    exports.describeDatabaseTarget = describeDatabaseTarget;
    exports.buildPooledDatabaseUrl = buildPooledDatabaseUrl;
    exports.summarizeConnectionFailure = summarizeConnectionFailure;
    var common_1 = __require("@nestjs/common");
    var config_1 = __require("@nestjs/config");
    var client_1 = __require("@prisma/client");
    function describeDatabaseTarget(rawUrl) {
      try {
        const parsed = new URL(rawUrl);
        const user = decodeURIComponent(parsed.username) || "(no user)";
        const database = parsed.pathname.replace(/^\//, "") || "(no database)";
        const port = parsed.port || "5432";
        return `${user}@${parsed.hostname}:${port}/${database}`;
      } catch {
        return "(unparseable DATABASE_URL)";
      }
    }
    function buildPooledDatabaseUrl(rawUrl, options) {
      const parsed = new URL(rawUrl);
      const isLocalHost = parsed.hostname === "localhost" || parsed.hostname === "127.0.0.1";
      const currentSslMode = parsed.searchParams.get("sslmode");
      if (currentSslMode === "disable" && !isLocalHost) {
        throw new Error("Insecure database configuration: sslmode=disable is not permitted for remote PostgreSQL hosts.");
      }
      if (options.sslCaPath) {
        parsed.searchParams.set("sslmode", "verify-full");
        parsed.searchParams.set("sslrootcert", options.sslCaPath);
      } else if (!currentSslMode && !isLocalHost) {
        parsed.searchParams.set("sslmode", "require");
      }
      if (!parsed.searchParams.has("connection_limit")) {
        parsed.searchParams.set("connection_limit", String(options.connectionLimit));
      }
      if (!parsed.searchParams.has("pool_timeout")) {
        parsed.searchParams.set("pool_timeout", String(options.poolTimeoutSeconds));
      }
      if (!parsed.searchParams.has("connect_timeout")) {
        parsed.searchParams.set("connect_timeout", String(options.connectTimeoutSeconds));
      }
      return parsed.toString();
    }
    function summarizeConnectionFailure(message) {
      if (message.includes("denied access on the database")) {
        return "Authentication was rejected by PostgreSQL \u2014 the username or password in DATABASE_URL is wrong, or that role has no CONNECT privilege on the database.";
      }
      if (message.includes("Can't reach database server") || message.includes("ECONNREFUSED")) {
        return "No PostgreSQL server accepted the connection \u2014 it is not running, or the host/port in DATABASE_URL is wrong.";
      }
      if (message.includes("does not exist")) {
        return "PostgreSQL accepted the credentials but the database named in DATABASE_URL does not exist.";
      }
      if (message.includes("timed out") || message.includes("ETIMEDOUT")) {
        return "The connection timed out \u2014 check network reachability, firewall rules, and DATABASE_CONNECT_TIMEOUT_SECONDS.";
      }
      return message.split("\n").filter(Boolean).pop() ?? message;
    }
    var PrismaService = PrismaService_1 = class PrismaService extends client_1.PrismaClient {
      logger = new common_1.Logger(PrismaService_1.name);
      target;
      constructor(configService) {
        const rawDatabaseUrl = configService.get("DATABASE_URL", { infer: true });
        const connectionLimit = configService.get("DATABASE_CONNECTION_LIMIT", {
          infer: true
        });
        const poolTimeoutSeconds = configService.get("DATABASE_POOL_TIMEOUT_SECONDS", { infer: true });
        const connectTimeoutSeconds = configService.get("DATABASE_CONNECT_TIMEOUT_SECONDS", { infer: true });
        const sslCaPath = configService.get("DATABASE_SSL_CA_PATH", {
          infer: true
        });
        const pooledUrl = buildPooledDatabaseUrl(rawDatabaseUrl, {
          connectionLimit,
          poolTimeoutSeconds,
          connectTimeoutSeconds,
          sslCaPath: sslCaPath || void 0
        });
        super({
          datasources: {
            db: {
              url: pooledUrl
            }
          },
          log: ["error", "warn"]
        });
        this.target = describeDatabaseTarget(rawDatabaseUrl);
      }
      async onModuleInit() {
        const maxAttempts = 3;
        for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
          try {
            await this.$connect();
            await this.verifyConnectivity();
            this.logger.log(`Database connected \u2014 ${this.target}`);
            return;
          } catch (err) {
            const message = err instanceof Error ? err.message : String(err);
            const isLastAttempt = attempt === maxAttempts;
            this.logger.warn(`Database connection attempt ${attempt}/${maxAttempts} to ${this.target} failed: ${summarizeConnectionFailure(message)}`);
            if (isLastAttempt) {
              throw new Error([
                `Unable to connect to PostgreSQL at ${this.target}.`,
                summarizeConnectionFailure(message),
                "",
                "Checklist:",
                "  1. Is PostgreSQL running?            pg_isready -h <host> -p <port>",
                '  2. Do the credentials work directly? psql "$DATABASE_URL" -c "select 1"',
                "  3. Is DATABASE_URL the one you think it is? A stale `export DATABASE_URL=...`",
                "     in your shell no longer overrides .env.local, but a stale running process does \u2014",
                "     restart the dev server after editing any .env file.",
                "  4. Have migrations been applied?     pnpm prisma:migrate:dev"
              ].join("\n"));
            }
            await new Promise((resolve) => setTimeout(resolve, 500 * attempt));
          }
        }
      }
      async onModuleDestroy() {
        await this.$disconnect();
      }
      async verifyConnectivity() {
        const rows = await this.$queryRaw`SELECT 1 AS ok`;
        return Array.isArray(rows) && rows[0]?.ok === 1;
      }
    };
    exports.PrismaService = PrismaService;
    exports.PrismaService = PrismaService = PrismaService_1 = __decorate([
      (0, common_1.Injectable)(),
      __metadata("design:paramtypes", [config_1.ConfigService])
    ], PrismaService);
  }
});

// dist/app.service.js
var require_app_service = __commonJS({
  "dist/app.service.js"(exports) {
    "use strict";
    var __decorate = exports && exports.__decorate || function(decorators, target, key, desc) {
      var c = arguments.length, r = c < 3 ? target : desc === null ? desc = Object.getOwnPropertyDescriptor(target, key) : desc, d;
      if (typeof Reflect === "object" && typeof Reflect.decorate === "function") r = Reflect.decorate(decorators, target, key, desc);
      else for (var i = decorators.length - 1; i >= 0; i--) if (d = decorators[i]) r = (c < 3 ? d(r) : c > 3 ? d(target, key, r) : d(target, key)) || r;
      return c > 3 && r && Object.defineProperty(target, key, r), r;
    };
    var __metadata = exports && exports.__metadata || function(k, v) {
      if (typeof Reflect === "object" && typeof Reflect.metadata === "function") return Reflect.metadata(k, v);
    };
    Object.defineProperty(exports, "__esModule", { value: true });
    exports.AppService = void 0;
    var common_1 = __require("@nestjs/common");
    var cache_service_1 = require_cache_service();
    var prisma_service_1 = require_prisma_service();
    var AppService = class AppService {
      prisma;
      cache;
      constructor(prisma, cache) {
        this.prisma = prisma;
        this.cache = cache;
      }
      getHello() {
        return "Artha Backend API \u2014 Know. Spend. Grow.";
      }
      getHealth() {
        return {
          status: "ok",
          uptimeSeconds: Math.floor(process.uptime()),
          timestamp: (/* @__PURE__ */ new Date()).toISOString()
        };
      }
      getLiveness() {
        return {
          status: "alive",
          uptimeSeconds: Math.floor(process.uptime()),
          memoryUsage: process.memoryUsage(),
          timestamp: (/* @__PURE__ */ new Date()).toISOString()
        };
      }
      async getReadiness() {
        let dbStatus = "connected";
        try {
          const isDbOk = await this.prisma.verifyConnectivity();
          if (!isDbOk) {
            dbStatus = "unhealthy";
          }
        } catch {
          dbStatus = "disconnected";
        }
        if (dbStatus !== "connected") {
          throw new common_1.ServiceUnavailableException({
            status: "unready",
            database: dbStatus,
            timestamp: (/* @__PURE__ */ new Date()).toISOString()
          });
        }
        return {
          status: "ready",
          database: dbStatus,
          cache: this.cache.isRedisConnected() ? "redis" : "in-memory-fallback",
          timestamp: (/* @__PURE__ */ new Date()).toISOString()
        };
      }
    };
    exports.AppService = AppService;
    exports.AppService = AppService = __decorate([
      (0, common_1.Injectable)(),
      __metadata("design:paramtypes", [
        prisma_service_1.PrismaService,
        cache_service_1.CacheService
      ])
    ], AppService);
  }
});

// dist/app.controller.js
var require_app_controller = __commonJS({
  "dist/app.controller.js"(exports) {
    "use strict";
    var __decorate = exports && exports.__decorate || function(decorators, target, key, desc) {
      var c = arguments.length, r = c < 3 ? target : desc === null ? desc = Object.getOwnPropertyDescriptor(target, key) : desc, d;
      if (typeof Reflect === "object" && typeof Reflect.decorate === "function") r = Reflect.decorate(decorators, target, key, desc);
      else for (var i = decorators.length - 1; i >= 0; i--) if (d = decorators[i]) r = (c < 3 ? d(r) : c > 3 ? d(target, key, r) : d(target, key)) || r;
      return c > 3 && r && Object.defineProperty(target, key, r), r;
    };
    var __metadata = exports && exports.__metadata || function(k, v) {
      if (typeof Reflect === "object" && typeof Reflect.metadata === "function") return Reflect.metadata(k, v);
    };
    Object.defineProperty(exports, "__esModule", { value: true });
    exports.AppController = void 0;
    var common_1 = __require("@nestjs/common");
    var swagger_1 = __require("@nestjs/swagger");
    var app_service_1 = require_app_service();
    var AppController = class AppController {
      appService;
      constructor(appService) {
        this.appService = appService;
      }
      getHello() {
        return this.appService.getHello();
      }
      getHealth() {
        return this.appService.getHealth();
      }
      getLiveness() {
        return this.appService.getLiveness();
      }
      async getReadiness() {
        return this.appService.getReadiness();
      }
    };
    exports.AppController = AppController;
    __decorate([
      (0, common_1.Get)(),
      (0, swagger_1.ApiOperation)({ summary: "Application root discovery ping" }),
      __metadata("design:type", Function),
      __metadata("design:paramtypes", []),
      __metadata("design:returntype", String)
    ], AppController.prototype, "getHello", null);
    __decorate([
      (0, common_1.Get)("health"),
      (0, swagger_1.ApiOperation)({
        summary: "General health check probe for load balancers and reverse proxies"
      }),
      (0, swagger_1.ApiResponse)({ status: 200, description: "Service is responding" }),
      __metadata("design:type", Function),
      __metadata("design:paramtypes", []),
      __metadata("design:returntype", Object)
    ], AppController.prototype, "getHealth", null);
    __decorate([
      (0, common_1.Get)("health/live"),
      (0, swagger_1.ApiOperation)({
        summary: "Process liveness probe for container orchestrators (Kubernetes/ECS)"
      }),
      (0, swagger_1.ApiResponse)({ status: 200, description: "Application process is alive" }),
      __metadata("design:type", Function),
      __metadata("design:paramtypes", []),
      __metadata("design:returntype", void 0)
    ], AppController.prototype, "getLiveness", null);
    __decorate([
      (0, common_1.Get)("health/ready"),
      (0, swagger_1.ApiOperation)({
        summary: "Readiness probe validating database and cache connectivity before serving traffic"
      }),
      (0, swagger_1.ApiResponse)({
        status: 200,
        description: "Service dependencies are ready to serve requests"
      }),
      (0, swagger_1.ApiResponse)({ status: 503, description: "Dependencies unavailable" }),
      __metadata("design:type", Function),
      __metadata("design:paramtypes", []),
      __metadata("design:returntype", Promise)
    ], AppController.prototype, "getReadiness", null);
    exports.AppController = AppController = __decorate([
      (0, swagger_1.ApiTags)("System & Observability"),
      (0, common_1.Controller)(),
      __metadata("design:paramtypes", [app_service_1.AppService])
    ], AppController);
  }
});

// dist/common/logging/security-logger.service.js
var require_security_logger_service = __commonJS({
  "dist/common/logging/security-logger.service.js"(exports) {
    "use strict";
    var __decorate = exports && exports.__decorate || function(decorators, target, key, desc) {
      var c = arguments.length, r = c < 3 ? target : desc === null ? desc = Object.getOwnPropertyDescriptor(target, key) : desc, d;
      if (typeof Reflect === "object" && typeof Reflect.decorate === "function") r = Reflect.decorate(decorators, target, key, desc);
      else for (var i = decorators.length - 1; i >= 0; i--) if (d = decorators[i]) r = (c < 3 ? d(r) : c > 3 ? d(target, key, r) : d(target, key)) || r;
      return c > 3 && r && Object.defineProperty(target, key, r), r;
    };
    var __metadata = exports && exports.__metadata || function(k, v) {
      if (typeof Reflect === "object" && typeof Reflect.metadata === "function") return Reflect.metadata(k, v);
    };
    var SecurityLoggerService_1;
    Object.defineProperty(exports, "__esModule", { value: true });
    exports.SecurityLoggerService = void 0;
    exports.redactMetadata = redactMetadata;
    var common_1 = __require("@nestjs/common");
    var prisma_service_1 = require_prisma_service();
    var SENSITIVE_KEYS = /* @__PURE__ */ new Set([
      "password",
      "currentpassword",
      "newpassword",
      "passwordhash",
      "otp",
      "otphash",
      "code",
      "accesstoken",
      "refreshtoken",
      "resettoken",
      "token",
      "tokenhash",
      "idtoken",
      "identitytoken",
      "authorization",
      "pin",
      "pinhash",
      "secret",
      "clientsecret",
      "apppassword"
    ]);
    function redactMetadata(input) {
      if (!input || typeof input !== "object") {
        return {};
      }
      const redacted = {};
      for (const [key, value] of Object.entries(input)) {
        const normalizedKey = key.toLowerCase().replace(/[_-]/g, "");
        if (SENSITIVE_KEYS.has(normalizedKey)) {
          redacted[key] = "[REDACTED]";
        } else if (Array.isArray(value)) {
          redacted[key] = value.map((item) => typeof item === "object" && item !== null ? redactMetadata(item) : item);
        } else if (typeof value === "object" && value !== null) {
          redacted[key] = redactMetadata(value);
        } else {
          redacted[key] = value;
        }
      }
      return redacted;
    }
    var SecurityLoggerService = SecurityLoggerService_1 = class SecurityLoggerService {
      prisma;
      logger = new common_1.Logger(SecurityLoggerService_1.name);
      constructor(prisma) {
        this.prisma = prisma;
      }
      async record(event) {
        const safeMetadata = redactMetadata(event.metadata);
        const logPayload = {
          eventType: event.eventType,
          userId: event.userId ?? null,
          sessionId: event.sessionId ?? null,
          ipAddress: event.ipAddress ?? null,
          metadata: safeMetadata,
          timestamp: (/* @__PURE__ */ new Date()).toISOString()
        };
        if (process.env.NODE_ENV !== "test") {
          this.logger.log(JSON.stringify(logPayload));
        }
        try {
          await this.prisma.securityEvent.create({
            data: {
              eventType: event.eventType,
              userId: event.userId ?? null,
              sessionId: event.sessionId ?? null,
              ipAddress: event.ipAddress ? event.ipAddress.slice(0, 64) : null,
              userAgent: event.userAgent ? event.userAgent.slice(0, 256) : null,
              metadata: safeMetadata
            }
          });
        } catch {
        }
      }
    };
    exports.SecurityLoggerService = SecurityLoggerService;
    exports.SecurityLoggerService = SecurityLoggerService = SecurityLoggerService_1 = __decorate([
      (0, common_1.Injectable)(),
      __metadata("design:paramtypes", [prisma_service_1.PrismaService])
    ], SecurityLoggerService);
  }
});

// dist/common/guards/ip-throttler.guard.js
var require_ip_throttler_guard = __commonJS({
  "dist/common/guards/ip-throttler.guard.js"(exports) {
    "use strict";
    var __decorate = exports && exports.__decorate || function(decorators, target, key, desc) {
      var c = arguments.length, r = c < 3 ? target : desc === null ? desc = Object.getOwnPropertyDescriptor(target, key) : desc, d;
      if (typeof Reflect === "object" && typeof Reflect.decorate === "function") r = Reflect.decorate(decorators, target, key, desc);
      else for (var i = decorators.length - 1; i >= 0; i--) if (d = decorators[i]) r = (c < 3 ? d(r) : c > 3 ? d(target, key, r) : d(target, key)) || r;
      return c > 3 && r && Object.defineProperty(target, key, r), r;
    };
    Object.defineProperty(exports, "__esModule", { value: true });
    exports.IpAwareThrottlerGuard = void 0;
    exports.resolveTrustedProxyHops = resolveTrustedProxyHops;
    exports.extractClientIp = extractClientIp;
    exports.extractRequestMetadata = extractRequestMetadata;
    var node_net_1 = __require("node:net");
    var common_1 = __require("@nestjs/common");
    var throttler_1 = __require("@nestjs/throttler");
    var MAX_TRUSTED_PROXY_HOPS = 10;
    function resolveTrustedProxyHops() {
      const raw = (process.env.TRUST_PROXY ?? "").trim().toLowerCase();
      if (raw === "") {
        return process.env.NODE_ENV === "production" ? 0 : 1;
      }
      if (raw === "false")
        return 0;
      if (raw === "true")
        return 1;
      const hops = Number(raw);
      return Number.isInteger(hops) && hops >= 0 && hops <= MAX_TRUSTED_PROXY_HOPS ? hops : 0;
    }
    function extractClientIp(req) {
      const hops = resolveTrustedProxyHops();
      if (hops > 0) {
        const headers = req.headers;
        const forwarded = headers?.["x-forwarded-for"];
        if (typeof forwarded === "string" && forwarded.trim().length > 0) {
          const chain = forwarded.split(",").map((entry) => entry.trim()).filter(Boolean);
          const candidate = chain.length >= hops ? chain[chain.length - hops] : void 0;
          if (candidate && (0, node_net_1.isIP)(candidate)) {
            return candidate.slice(0, 64);
          }
        }
      }
      if (typeof req.ip === "string" && req.ip.trim().length > 0) {
        return req.ip.trim().slice(0, 64);
      }
      return null;
    }
    function extractRequestMetadata(req) {
      const rawUserAgent = req.headers?.["user-agent"];
      return {
        ipAddress: extractClientIp(req),
        userAgent: typeof rawUserAgent === "string" && rawUserAgent.trim().length > 0 ? rawUserAgent.trim().slice(0, 256) : null
      };
    }
    var IpAwareThrottlerGuard = class IpAwareThrottlerGuard extends throttler_1.ThrottlerGuard {
      async getTracker(req) {
        return extractClientIp(req) ?? "unknown-client";
      }
    };
    exports.IpAwareThrottlerGuard = IpAwareThrottlerGuard;
    exports.IpAwareThrottlerGuard = IpAwareThrottlerGuard = __decorate([
      (0, common_1.Injectable)()
    ], IpAwareThrottlerGuard);
  }
});

// dist/common/time/local-calendar.js
var require_local_calendar = __commonJS({
  "dist/common/time/local-calendar.js"(exports) {
    "use strict";
    Object.defineProperty(exports, "__esModule", { value: true });
    exports.PERIODS = exports.DEFAULT_TIMEZONE = void 0;
    exports.isValidTimeZone = isValidTimeZone;
    exports.localDateOf = localDateOf;
    exports.startOfLocalDay = startOfLocalDay;
    exports.addDays = addDays;
    exports.addMonths = addMonths;
    exports.compareLocalDates = compareLocalDates;
    exports.daysBetween = daysBetween;
    exports.isoWeekday = isoWeekday;
    exports.startOfIsoWeek = startOfIsoWeek;
    exports.startOfMonth = startOfMonth;
    exports.endOfMonth = endOfMonth;
    exports.formatLocalDate = formatLocalDate;
    exports.parseLocalDate = parseLocalDate;
    exports.toUtcRange = toUtcRange;
    exports.resolvePeriod = resolvePeriod;
    exports.DEFAULT_TIMEZONE = "Asia/Kolkata";
    var LOCAL_DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;
    var TIMEZONE_PATTERN = /^[A-Za-z][A-Za-z0-9_+-]*(\/[A-Za-z0-9_+-]+){0,2}$/;
    var formatterCache = /* @__PURE__ */ new Map();
    function formatterFor(timeZone) {
      let formatter = formatterCache.get(timeZone);
      if (!formatter) {
        formatter = new Intl.DateTimeFormat("en-US", {
          timeZone,
          year: "numeric",
          month: "numeric",
          day: "numeric",
          hour: "numeric",
          minute: "numeric",
          second: "numeric",
          hourCycle: "h23"
        });
        formatterCache.set(timeZone, formatter);
      }
      return formatter;
    }
    function isValidTimeZone(timeZone) {
      if (typeof timeZone !== "string" || timeZone.length > 64 || !TIMEZONE_PATTERN.test(timeZone)) {
        return false;
      }
      try {
        formatterFor(timeZone);
        return true;
      } catch {
        return false;
      }
    }
    function wallClockAt(instant, timeZone) {
      const parts = formatterFor(timeZone).formatToParts(instant);
      const pick = (type) => Number(parts.find((p) => p.type === type)?.value);
      return {
        year: pick("year"),
        month: pick("month"),
        day: pick("day"),
        hour: pick("hour"),
        minute: pick("minute"),
        second: pick("second")
      };
    }
    function offsetMsAt(instant, timeZone) {
      const wall = wallClockAt(instant, timeZone);
      const wallAsUtc = Date.UTC(wall.year, wall.month - 1, wall.day, wall.hour, wall.minute, wall.second);
      const wholeSeconds = Math.floor(instant.getTime() / 1e3) * 1e3;
      return wallAsUtc - wholeSeconds;
    }
    function localDateOf(instant, timeZone) {
      const { year, month, day } = wallClockAt(instant, timeZone);
      return { year, month, day };
    }
    function startOfLocalDay(date, timeZone) {
      const guess = Date.UTC(date.year, date.month - 1, date.day);
      const firstOffset = offsetMsAt(new Date(guess), timeZone);
      let candidate = guess - firstOffset;
      const secondOffset = offsetMsAt(new Date(candidate), timeZone);
      if (secondOffset !== firstOffset) {
        candidate = guess - secondOffset;
      }
      return new Date(candidate);
    }
    function addDays(date, days) {
      const t = new Date(Date.UTC(date.year, date.month - 1, date.day + days));
      return {
        year: t.getUTCFullYear(),
        month: t.getUTCMonth() + 1,
        day: t.getUTCDate()
      };
    }
    function addMonths(date, months) {
      const t = new Date(Date.UTC(date.year, date.month - 1 + months, 1));
      return { year: t.getUTCFullYear(), month: t.getUTCMonth() + 1, day: 1 };
    }
    function compareLocalDates(a, b) {
      return Date.UTC(a.year, a.month - 1, a.day) - Date.UTC(b.year, b.month - 1, b.day);
    }
    function daysBetween(a, b) {
      return Math.round(compareLocalDates(b, a) / 864e5);
    }
    function isoWeekday(date) {
      const d = new Date(Date.UTC(date.year, date.month - 1, date.day)).getUTCDay();
      return d === 0 ? 7 : d;
    }
    function startOfIsoWeek(date) {
      return addDays(date, 1 - isoWeekday(date));
    }
    function startOfMonth(date) {
      return { year: date.year, month: date.month, day: 1 };
    }
    function endOfMonth(date) {
      return addDays(addMonths(date, 1), -1);
    }
    function formatLocalDate(date) {
      const pad = (n, w = 2) => String(n).padStart(w, "0");
      return `${pad(date.year, 4)}-${pad(date.month)}-${pad(date.day)}`;
    }
    function parseLocalDate(value) {
      const match = LOCAL_DATE_PATTERN.exec(value);
      if (!match)
        return void 0;
      const date = {
        year: Number(match[1]),
        month: Number(match[2]),
        day: Number(match[3])
      };
      const roundTrip = new Date(Date.UTC(date.year, date.month - 1, date.day));
      if (roundTrip.getUTCFullYear() !== date.year || roundTrip.getUTCMonth() + 1 !== date.month || roundTrip.getUTCDate() !== date.day) {
        return void 0;
      }
      return date;
    }
    function toUtcRange(range, timeZone) {
      return {
        startUtc: startOfLocalDay(range.from, timeZone),
        endUtc: startOfLocalDay(addDays(range.to, 1), timeZone)
      };
    }
    exports.PERIODS = [
      "TODAY",
      "YESTERDAY",
      "LAST_3_DAYS",
      "THIS_WEEK",
      "LAST_7_DAYS",
      "THIS_MONTH",
      "LAST_MONTH",
      "LAST_30_DAYS",
      "THIS_QUARTER",
      "THIS_HALF_YEAR",
      "THIS_YEAR",
      "THIS_FINANCIAL_YEAR",
      "CUSTOM"
    ];
    function resolvePeriod(period, today) {
      switch (period) {
        case "TODAY":
          return { from: today, to: today };
        case "YESTERDAY": {
          const y = addDays(today, -1);
          return { from: y, to: y };
        }
        case "LAST_3_DAYS":
          return { from: addDays(today, -2), to: today };
        case "LAST_7_DAYS":
          return { from: addDays(today, -6), to: today };
        case "LAST_30_DAYS":
          return { from: addDays(today, -29), to: today };
        case "THIS_WEEK": {
          const from = startOfIsoWeek(today);
          return { from, to: addDays(from, 6) };
        }
        case "THIS_MONTH":
          return { from: startOfMonth(today), to: endOfMonth(today) };
        case "LAST_MONTH": {
          const prev = addMonths(today, -1);
          return { from: prev, to: endOfMonth(prev) };
        }
        case "THIS_QUARTER": {
          const firstMonth = Math.floor((today.month - 1) / 3) * 3 + 1;
          const from = { year: today.year, month: firstMonth, day: 1 };
          return { from, to: addDays(addMonths(from, 3), -1) };
        }
        case "THIS_HALF_YEAR": {
          const from = {
            year: today.year,
            month: today.month <= 6 ? 1 : 7,
            day: 1
          };
          return { from, to: addDays(addMonths(from, 6), -1) };
        }
        case "THIS_YEAR":
          return {
            from: { year: today.year, month: 1, day: 1 },
            to: { year: today.year, month: 12, day: 31 }
          };
        case "THIS_FINANCIAL_YEAR": {
          const startYear = today.month >= 4 ? today.year : today.year - 1;
          return {
            from: { year: startYear, month: 4, day: 1 },
            to: { year: startYear + 1, month: 3, day: 31 }
          };
        }
      }
    }
  }
});

// dist/auth/crypto.service.js
var require_crypto_service = __commonJS({
  "dist/auth/crypto.service.js"(exports) {
    "use strict";
    var __createBinding = exports && exports.__createBinding || (Object.create ? (function(o, m, k, k2) {
      if (k2 === void 0) k2 = k;
      var desc = Object.getOwnPropertyDescriptor(m, k);
      if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
        desc = { enumerable: true, get: function() {
          return m[k];
        } };
      }
      Object.defineProperty(o, k2, desc);
    }) : (function(o, m, k, k2) {
      if (k2 === void 0) k2 = k;
      o[k2] = m[k];
    }));
    var __setModuleDefault = exports && exports.__setModuleDefault || (Object.create ? (function(o, v) {
      Object.defineProperty(o, "default", { enumerable: true, value: v });
    }) : function(o, v) {
      o["default"] = v;
    });
    var __decorate = exports && exports.__decorate || function(decorators, target, key, desc) {
      var c = arguments.length, r = c < 3 ? target : desc === null ? desc = Object.getOwnPropertyDescriptor(target, key) : desc, d;
      if (typeof Reflect === "object" && typeof Reflect.decorate === "function") r = Reflect.decorate(decorators, target, key, desc);
      else for (var i = decorators.length - 1; i >= 0; i--) if (d = decorators[i]) r = (c < 3 ? d(r) : c > 3 ? d(target, key, r) : d(target, key)) || r;
      return c > 3 && r && Object.defineProperty(target, key, r), r;
    };
    var __importStar = exports && exports.__importStar || /* @__PURE__ */ (function() {
      var ownKeys = function(o) {
        ownKeys = Object.getOwnPropertyNames || function(o2) {
          var ar = [];
          for (var k in o2) if (Object.prototype.hasOwnProperty.call(o2, k)) ar[ar.length] = k;
          return ar;
        };
        return ownKeys(o);
      };
      return function(mod) {
        if (mod && mod.__esModule) return mod;
        var result = {};
        if (mod != null) {
          for (var k = ownKeys(mod), i = 0; i < k.length; i++) if (k[i] !== "default") __createBinding(result, mod, k[i]);
        }
        __setModuleDefault(result, mod);
        return result;
      };
    })();
    Object.defineProperty(exports, "__esModule", { value: true });
    exports.CryptoService = void 0;
    var common_1 = __require("@nestjs/common");
    var argon2 = __importStar(__require("argon2"));
    var node_crypto_1 = __require("node:crypto");
    var ARGON2_OPTIONS = {
      type: argon2.argon2id,
      memoryCost: 19456,
      timeCost: 2,
      parallelism: 1
    };
    var CryptoService = class CryptoService {
      normalizeEmail(email) {
        return email.trim().toLowerCase();
      }
      async hashPassword(password) {
        return argon2.hash(password, ARGON2_OPTIONS);
      }
      async verifyPassword(hash, candidate) {
        try {
          return await argon2.verify(hash, candidate);
        } catch {
          return false;
        }
      }
      async hashSecret(secret) {
        return argon2.hash(secret, ARGON2_OPTIONS);
      }
      async verifySecret(hash, candidate) {
        try {
          return await argon2.verify(hash, candidate);
        } catch {
          return false;
        }
      }
      generateSixDigitOtp() {
        const num = (0, node_crypto_1.randomInt)(0, 1e6);
        return num.toString().padStart(6, "0");
      }
      generateOpaqueToken(byteLength = 48) {
        return (0, node_crypto_1.randomBytes)(byteLength).toString("base64url");
      }
      hashOpaqueToken(rawToken) {
        return (0, node_crypto_1.createHash)("sha256").update(rawToken, "utf8").digest("hex");
      }
      constantTimeEqualHex(hexA, hexB) {
        if (hexA.length !== hexB.length)
          return false;
        const bufA = Buffer.from(hexA, "hex");
        const bufB = Buffer.from(hexB, "hex");
        if (bufA.length !== bufB.length)
          return false;
        return (0, node_crypto_1.timingSafeEqual)(bufA, bufB);
      }
    };
    exports.CryptoService = CryptoService;
    exports.CryptoService = CryptoService = __decorate([
      (0, common_1.Injectable)()
    ], CryptoService);
  }
});

// dist/email/email.tokens.js
var require_email_tokens = __commonJS({
  "dist/email/email.tokens.js"(exports) {
    "use strict";
    Object.defineProperty(exports, "__esModule", { value: true });
    exports.EMAIL_DESIGN_TOKENS = void 0;
    exports.EMAIL_DESIGN_TOKENS = {
      colors: {
        primaryNavy: "#102A56",
        secondaryBlue: "#2878D4",
        lightBlueSurface: "#EAF4FF",
        accentBlue: "#0066CC",
        emailBackground: "#F4F7FB",
        cardBackground: "#FFFFFF",
        border: "#E5EAF2",
        divider: "#EDF2F7",
        textPrimary: "#172033",
        textSecondary: "#667085",
        textMuted: "#94A3B8",
        textInverse: "#FFFFFF",
        success: "#059669",
        successSurface: "#ECFDF5",
        successBorder: "#A7F3D0",
        warning: "#D97706",
        warningSurface: "#FFFBEB",
        warningBorder: "#FDE68A",
        danger: "#DC2626",
        dangerSurface: "#FEF2F2",
        dangerBorder: "#FECACA",
        infoSurface: "#F0F7FF",
        infoBorder: "#BAE6FD"
      },
      typography: {
        fontFamily: "-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif",
        codeFontFamily: "'SFMono-Regular', Consolas, 'Liberation Mono', Menlo, Courier, monospace"
      },
      dimensions: {
        containerMaxWidth: "580px",
        borderRadiusCard: "10px",
        borderRadiusButton: "6px",
        borderRadiusBadge: "6px"
      },
      branding: {
        appName: "Artha",
        tagline: "Know. Spend. Grow.",
        defaultSupportEmail: "aartha.app@gmail.com",
        defaultAppUrl: "https://artha.app",
        defaultLogoUrl: "https://raw.githubusercontent.com/13vanshmehta/Artha-App/main/src/assets/branding/artha_icon_blue.png"
      }
    };
  }
});

// dist/email/email.utils.js
var require_email_utils = __commonJS({
  "dist/email/email.utils.js"(exports) {
    "use strict";
    Object.defineProperty(exports, "__esModule", { value: true });
    exports.escapeHtml = escapeHtml;
    exports.formatEmailCurrency = formatEmailCurrency;
    exports.formatEmailDate = formatEmailDate;
    function escapeHtml(str) {
      if (str === null || str === void 0)
        return "";
      const s = String(str);
      return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
    }
    function formatEmailCurrency(amount, currency = "INR") {
      const rounded = Math.round(amount * 100) / 100;
      const numFormatted = rounded.toLocaleString("en-IN", {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2
      });
      const upper = (currency || "INR").toUpperCase();
      if (upper === "INR") {
        return `\u20B9${numFormatted}`;
      }
      if (upper === "USD") {
        return `$${numFormatted}`;
      }
      if (upper === "EUR") {
        return `\u20AC${numFormatted}`;
      }
      if (upper === "GBP") {
        return `\xA3${numFormatted}`;
      }
      return `${upper} ${numFormatted}`;
    }
    function formatEmailDate(date) {
      const d = new Date(date);
      if (Number.isNaN(d.getTime()))
        return "";
      return d.toUTCString().replace("GMT", "UTC");
    }
  }
});

// dist/email/email.components.js
var require_email_components = __commonJS({
  "dist/email/email.components.js"(exports) {
    "use strict";
    Object.defineProperty(exports, "__esModule", { value: true });
    exports.renderEmailHeading = renderEmailHeading;
    exports.renderCtaButton = renderCtaButton;
    exports.renderOtpBox = renderOtpBox;
    exports.renderInfoPanel = renderInfoPanel;
    exports.renderDetailsTable = renderDetailsTable;
    exports.renderDivider = renderDivider;
    var email_tokens_1 = require_email_tokens();
    var email_utils_1 = require_email_utils();
    var tokens = email_tokens_1.EMAIL_DESIGN_TOKENS;
    function renderEmailHeading(title, subtitle) {
      return `
    <h1 class="text-navy" style="margin: 0 0 ${subtitle ? "8px" : "20px"} 0; font-size: 22px; font-weight: 700; color: ${tokens.colors.primaryNavy}; line-height: 1.3; letter-spacing: -0.2px;">
      ${(0, email_utils_1.escapeHtml)(title)}
    </h1>
    ${subtitle ? `<p class="text-secondary" style="margin: 0 0 24px 0; font-size: 14px; color: ${tokens.colors.textSecondary}; line-height: 1.5;">${(0, email_utils_1.escapeHtml)(subtitle)}</p>` : ""}
  `;
    }
    function renderCtaButton(label, url) {
      return `
    <table role="presentation" border="0" cellpadding="0" cellspacing="0" style="margin: 28px 0;">
      <tr>
        <td align="center" class="bg-navy" style="border-radius: ${tokens.dimensions.borderRadiusButton}; background-color: ${tokens.colors.primaryNavy};">
          <a href="${(0, email_utils_1.escapeHtml)(url)}" target="_blank" class="text-inverse" style="display: inline-block; padding: 13px 28px; font-size: 14px; font-weight: 600; color: ${tokens.colors.textInverse}; text-decoration: none; border-radius: ${tokens.dimensions.borderRadiusButton}; line-height: 1.2;">
            ${(0, email_utils_1.escapeHtml)(label)} &rarr;
          </a>
        </td>
      </tr>
    </table>
  `;
    }
    function renderOtpBox(code, expiryNote) {
      return `
    <div style="margin: 28px 0; text-align: center;">
      <div class="bg-otp" style="display: inline-block; background-color: ${tokens.colors.lightBlueSurface}; border: 1px solid ${tokens.colors.infoBorder}; border-radius: 8px; padding: 18px 36px; max-width: 100%; box-sizing: border-box;">
        <span class="text-navy" style="font-family: ${tokens.typography.codeFontFamily}; font-size: 32px; font-weight: 700; letter-spacing: 6px; color: ${tokens.colors.primaryNavy}; display: inline-block;">
          ${(0, email_utils_1.escapeHtml)(code)}
        </span>
      </div>
      ${expiryNote ? `<p class="text-secondary" style="margin: 10px 0 0 0; font-size: 13px; color: ${tokens.colors.textSecondary};">${(0, email_utils_1.escapeHtml)(expiryNote)}</p>` : ""}
    </div>
  `;
    }
    function renderInfoPanel(content, variant = "info") {
      let bgColor = tokens.colors.infoSurface;
      let borderColor = tokens.colors.infoBorder;
      let textColor = tokens.colors.textPrimary;
      let bgClass = "bg-panel-info";
      let textClass = "text-primary";
      let label = "Note:";
      if (variant === "security") {
        bgColor = tokens.colors.infoSurface;
        borderColor = tokens.colors.infoBorder;
        textColor = tokens.colors.primaryNavy;
        bgClass = "bg-panel-info";
        textClass = "text-navy";
        label = "Security Notice:";
      } else if (variant === "warning") {
        bgColor = tokens.colors.warningSurface;
        borderColor = tokens.colors.warningBorder;
        textColor = tokens.colors.warning;
        bgClass = "bg-panel-warning";
        textClass = "text-warning";
        label = "Important:";
      } else if (variant === "success") {
        bgColor = tokens.colors.successSurface;
        borderColor = tokens.colors.successBorder;
        textColor = tokens.colors.success;
        bgClass = "bg-panel-success";
        textClass = "text-success";
        label = "Confirmed:";
      }
      return `
    <div class="${bgClass} ${textClass}" style="background-color: ${bgColor}; border: 1px solid ${borderColor}; border-radius: 6px; padding: 14px 16px; margin: 24px 0; font-size: 13px; line-height: 1.5; color: ${textColor}; word-wrap: break-word;">
      <strong>${label}</strong> ${(0, email_utils_1.escapeHtml)(content)}
    </div>
  `;
    }
    function renderDetailsTable(rows) {
      const renderedRows = rows.map((r, idx) => `
      <tr>
        <td class="hairline" style="padding: 10px 16px; ${idx < rows.length - 1 ? `border-bottom: 1px solid ${tokens.colors.divider};` : ""} font-size: 13px; color: ${tokens.colors.textSecondary}; vertical-align: top; width: 38%; word-wrap: break-word;">
          <span class="text-secondary" style="color: ${tokens.colors.textSecondary};">${(0, email_utils_1.escapeHtml)(r.label)}</span>
        </td>
        <td class="hairline" style="padding: 10px 16px; ${idx < rows.length - 1 ? `border-bottom: 1px solid ${tokens.colors.divider};` : ""} font-size: 13px; font-weight: ${r.isBold ? "600" : "400"}; text-align: right; vertical-align: top; width: 62%; word-wrap: break-word;">
          <span class="text-primary" style="color: ${tokens.colors.textPrimary};">${(0, email_utils_1.escapeHtml)(r.value)}</span>
        </td>
      </tr>
    `).join("");
      return `
    <table role="presentation" border="0" cellpadding="0" cellspacing="0" width="100%" class="details-table bg-surface" style="background-color: #FBFDFF; border: 1px solid ${tokens.colors.border}; border-radius: 8px; margin: 20px 0;">
      ${renderedRows}
    </table>
  `;
    }
    function renderDivider() {
      return `<hr style="border: 0; border-top: 1px solid ${tokens.colors.divider}; margin: 24px 0;" />`;
    }
  }
});

// dist/email/email.layout.js
var require_email_layout = __commonJS({
  "dist/email/email.layout.js"(exports) {
    "use strict";
    Object.defineProperty(exports, "__esModule", { value: true });
    exports.renderEmailLayout = renderEmailLayout;
    var email_tokens_1 = require_email_tokens();
    var email_utils_1 = require_email_utils();
    function renderEmailLayout(options) {
      const { title, preheader, contentHtml, config } = options;
      const tokens = email_tokens_1.EMAIL_DESIGN_TOKENS;
      const appName = (0, email_utils_1.escapeHtml)(config.appName || tokens.branding.appName);
      const tagline = (0, email_utils_1.escapeHtml)(tokens.branding.tagline);
      const supportEmail = (0, email_utils_1.escapeHtml)(config.supportEmail || tokens.branding.defaultSupportEmail);
      const logoUrl = config.logoUrl || tokens.branding.defaultLogoUrl;
      const currentYear = (/* @__PURE__ */ new Date()).getFullYear();
      return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <meta http-equiv="X-UA-Compatible" content="IE=edge">
  <meta name="color-scheme" content="light">
  <meta name="supported-color-schemes" content="light">
  <title>${(0, email_utils_1.escapeHtml)(title)}</title>
  <!--[if mso]>
  <style type="text/css">
    body, table, td {font-family: Arial, Helvetica, sans-serif !important;}
  </style>
  <![endif]-->
  <style type="text/css">
    body {
      margin: 0;
      padding: 0;
      -webkit-text-size-adjust: 100%;
      -ms-text-size-adjust: 100%;
      background-color: ${tokens.colors.emailBackground};
    }
    table {
      border-collapse: collapse;
      mso-table-lspace: 0pt;
      mso-table-rspace: 0pt;
    }
    img {
      border: 0;
      height: auto;
      line-height: 100%;
      outline: none;
      text-decoration: none;
    }
    @media only screen and (max-width: 600px) {
      .email-container {
        width: 100% !important;
        max-width: 100% !important;
      }
      .card-body {
        padding: 28px 20px !important;
      }
      .details-table td {
        padding-left: 14px !important;
        padding-right: 14px !important;
      }
    }
    /* Lock the design to the light palette \u2014 prevents Gmail/Outlook/Apple Mail
       "smart" dark mode from re-coloring individual elements and breaking the
       layout (borders/dividers surviving while backgrounds invert). */
    :root {
      color-scheme: light;
      supported-color-schemes: light;
    }
    [data-ogsc] .bg-page,
    [data-ogsb] .bg-page {
      background-color: ${tokens.colors.emailBackground} !important;
    }
    [data-ogsc] .bg-card,
    [data-ogsb] .bg-card {
      background-color: ${tokens.colors.cardBackground} !important;
      border-color: ${tokens.colors.border} !important;
    }
    [data-ogsc] .bg-surface,
    [data-ogsb] .bg-surface {
      background-color: #FBFDFF !important;
      border-color: ${tokens.colors.border} !important;
    }
    [data-ogsc] .hairline,
    [data-ogsb] .hairline {
      border-color: ${tokens.colors.divider} !important;
    }
    [data-ogsc] .bg-navy,
    [data-ogsb] .bg-navy {
      background-color: ${tokens.colors.primaryNavy} !important;
    }
    [data-ogsc] .bg-otp,
    [data-ogsb] .bg-otp {
      background-color: ${tokens.colors.lightBlueSurface} !important;
      border-color: ${tokens.colors.infoBorder} !important;
    }
    [data-ogsc] .bg-panel-info,
    [data-ogsb] .bg-panel-info {
      background-color: ${tokens.colors.infoSurface} !important;
      border-color: ${tokens.colors.infoBorder} !important;
    }
    [data-ogsc] .bg-panel-warning,
    [data-ogsb] .bg-panel-warning {
      background-color: ${tokens.colors.warningSurface} !important;
      border-color: ${tokens.colors.warningBorder} !important;
    }
    [data-ogsc] .bg-panel-success,
    [data-ogsb] .bg-panel-success {
      background-color: ${tokens.colors.successSurface} !important;
      border-color: ${tokens.colors.successBorder} !important;
    }
    [data-ogsc] .text-navy { color: ${tokens.colors.primaryNavy} !important; }
    [data-ogsc] .text-primary { color: ${tokens.colors.textPrimary} !important; }
    [data-ogsc] .text-secondary { color: ${tokens.colors.textSecondary} !important; }
    [data-ogsc] .text-muted { color: ${tokens.colors.textMuted} !important; }
    [data-ogsc] .text-inverse { color: ${tokens.colors.textInverse} !important; }
    [data-ogsc] .text-warning { color: ${tokens.colors.warning} !important; }
    [data-ogsc] .text-success { color: ${tokens.colors.success} !important; }
  </style>
</head>
<body style="margin:0;padding:0;background-color:${tokens.colors.emailBackground};font-family:${tokens.typography.fontFamily};">
  <!-- Preheader text for inbox snippet -->
  <div style="display:none;font-size:1px;color:${tokens.colors.emailBackground};line-height:1px;max-height:0px;max-width:0px;opacity:0;overflow:hidden;mso-hide:all;">
    ${(0, email_utils_1.escapeHtml)(preheader)}
  </div>

  <table role="presentation" border="0" cellpadding="0" cellspacing="0" width="100%" class="bg-page" style="background-color:${tokens.colors.emailBackground};">
    <tr>
      <td align="center" style="padding: 32px 16px;">
        <table role="presentation" border="0" cellpadding="0" cellspacing="0" width="100%" class="email-container" style="max-width:${tokens.dimensions.containerMaxWidth};margin:0 auto;">
          <!-- Header with Logo & Brand -->
          <tr>
            <td align="center" style="padding-bottom: 24px;">
              <table role="presentation" border="0" cellpadding="0" cellspacing="0">
                <tr>
                  <td align="center" style="vertical-align:middle;">
                    ${logoUrl ? `<img src="${(0, email_utils_1.escapeHtml)(logoUrl)}" alt="${appName}" width="34" height="34" style="display:block;border-radius:8px;margin-bottom:8px;" />` : ""}
                    <div class="text-navy" style="font-size: 20px; font-weight: 700; color: ${tokens.colors.primaryNavy}; letter-spacing: -0.3px;">
                      ${appName}
                    </div>
                    <div class="text-secondary" style="font-size: 11px; font-weight: 500; color: ${tokens.colors.textSecondary}; letter-spacing: 0.8px; text-transform: uppercase; margin-top: 2px;">
                      ${tagline}
                    </div>
                  </td>
                </tr>
              </table>
            </td>
          </tr>

          <!-- Main Content Card -->
          <tr>
            <td class="bg-card" style="background-color:${tokens.colors.cardBackground};border-radius:${tokens.dimensions.borderRadiusCard};border:1px solid ${tokens.colors.border};box-shadow: 0 1px 3px rgba(16,42,86,0.04);overflow:hidden;">
              <table role="presentation" border="0" cellpadding="0" cellspacing="0" width="100%">
                <tr>
                  <td class="card-body text-primary" style="padding: 36px 32px; color:${tokens.colors.textPrimary};font-size:15px;line-height:1.6;">
                    ${contentHtml}
                  </td>
                </tr>
              </table>
            </td>
          </tr>

          <!-- Footer -->
          <tr>
            <td align="center" class="text-secondary" style="padding-top: 24px; padding-bottom: 12px; font-size: 12px; line-height: 1.6; color: ${tokens.colors.textSecondary};">
              <p style="margin: 0 0 6px 0;">
                This is a secure transactional message from <strong>${appName}</strong>.
              </p>
              <p style="margin: 0 0 8px 0;">
                Need assistance? Reach our team at <a href="mailto:${supportEmail}" style="color:${tokens.colors.secondaryBlue};text-decoration:none;font-weight:500;">${supportEmail}</a>.
              </p>
              <p class="text-muted" style="margin: 0; color: ${tokens.colors.textMuted}; font-size: 11px;">
                &copy; ${currentYear} ${appName}. Know. Spend. Grow. All rights reserved.
              </p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
    }
  }
});

// dist/email/email-templates.js
var require_email_templates = __commonJS({
  "dist/email/email-templates.js"(exports) {
    "use strict";
    Object.defineProperty(exports, "__esModule", { value: true });
    exports.renderWelcomeTemplate = renderWelcomeTemplate;
    exports.renderVerificationOtpTemplate = renderVerificationOtpTemplate;
    exports.renderVerificationConfirmedTemplate = renderVerificationConfirmedTemplate;
    exports.renderPasswordResetTemplate = renderPasswordResetTemplate;
    exports.renderPasswordChangedTemplate = renderPasswordChangedTemplate;
    exports.renderNewSignInTemplate = renderNewSignInTemplate;
    exports.renderEmailChangedTemplate = renderEmailChangedTemplate;
    exports.renderGroupInvitationTemplate = renderGroupInvitationTemplate;
    exports.renderExpenseAddedTemplate = renderExpenseAddedTemplate;
    exports.renderSettlementRecordedTemplate = renderSettlementRecordedTemplate;
    exports.renderExpenseReminderTemplate = renderExpenseReminderTemplate;
    exports.renderAccountDeletedTemplate = renderAccountDeletedTemplate;
    var email_components_1 = require_email_components();
    var email_layout_1 = require_email_layout();
    var email_utils_1 = require_email_utils();
    function renderWelcomeTemplate(data, config) {
      const subject = "Welcome to Artha \u2014 let's get started!";
      const preheader = "Start understanding, tracking, and growing your finances today.";
      const exploreUrl = data.exploreUrl || config.appUrl;
      const contentHtml = `
    ${(0, email_components_1.renderEmailHeading)(`Welcome, ${data.displayName}!`, "Your journey to financial clarity starts here.")}
    <p style="margin: 0 0 16px 0;">
      Thank you for creating an account with <strong>${(0, email_utils_1.escapeHtml)(config.appName)}</strong>. We designed Artha to help you track spending effortlessly, understand where your money goes, and make confident financial decisions.
    </p>
    <p style="margin: 0 0 16px 0;">
      Here is what you can do right away:
    </p>
    <ul style="margin: 0 0 20px 0; padding-left: 20px; line-height: 1.6; color: #475569;">
      <li style="margin-bottom: 8px;"><strong>Track Expenses:</strong> Categorize daily spending with clean visual analytics.</li>
      <li style="margin-bottom: 8px;"><strong>Collaborate Seamlessly:</strong> Split expenses with friends, family, or housemates without spreadsheet headaches.</li>
      <li style="margin-bottom: 8px;"><strong>Protect Your Data:</strong> Enjoy secure sessions, optional device biometric lock, and end-to-end privacy.</li>
    </ul>

    ${(0, email_components_1.renderCtaButton)("Explore Artha", exploreUrl)}

    ${(0, email_components_1.renderInfoPanel)("Tip: You can enable Biometric or PIN unlock in Account Settings to keep Artha private on this device.", "info")}
  `;
      const text = [
        `Welcome to Artha, ${data.displayName}!`,
        "",
        "Your journey to financial clarity starts here. We designed Artha to help you track spending effortlessly, understand where your money goes, and make confident financial decisions.",
        "",
        "Key features:",
        "- Track Expenses: Categorize daily spending with clean visual analytics.",
        "- Collaborate Seamlessly: Split group expenses with friends and housemates.",
        "- Protect Your Data: Secure sessions with optional biometric app lock.",
        "",
        `Open Artha: ${exploreUrl}`,
        "",
        `Need help? Contact our support team at ${config.supportEmail}.`
      ].join("\n");
      const html = (0, email_layout_1.renderEmailLayout)({
        title: subject,
        preheader,
        contentHtml,
        config
      });
      return { subject, preheader, html, text };
    }
    function renderVerificationOtpTemplate(data, config) {
      const subject = "Your Artha verification code";
      const preheader = `${data.otp} is your Artha verification code. Expires in ${data.expiresInMinutes} minutes.`;
      const contentHtml = `
    ${(0, email_components_1.renderEmailHeading)("Verify your email address", "Please enter this code in the Artha app to complete your sign-up.")}
    <p style="margin: 0 0 8px 0;">
      Hi ${(0, email_utils_1.escapeHtml)(data.displayName)},
    </p>
    <p style="margin: 0 0 16px 0;">
      Use the following single-use verification code to confirm your email address and activate your Artha workspace:
    </p>

    ${(0, email_components_1.renderOtpBox)(data.otp, `Valid for ${data.expiresInMinutes} minutes. Never share this code with anyone.`)}

    ${(0, email_components_1.renderInfoPanel)("If you did not request this verification code or create an Artha account, you can safely disregard this email.", "security")}
  `;
      const text = [
        `Hi ${data.displayName},`,
        "",
        `Your Artha verification code is: ${data.otp}`,
        `This single-use code expires in ${data.expiresInMinutes} minutes.`,
        "",
        "Enter this code in the Artha app to verify your account.",
        "Never share this code with anyone. Artha representatives will never ask for your code.",
        "",
        "If you did not create an Artha account, you can safely ignore this email."
      ].join("\n");
      const html = (0, email_layout_1.renderEmailLayout)({
        title: subject,
        preheader,
        contentHtml,
        config
      });
      return { subject, preheader, html, text };
    }
    function renderVerificationConfirmedTemplate(data, config) {
      const subject = "Your Artha email is verified";
      const preheader = "Your email address has been verified. Welcome to Artha!";
      const appUrl = data.appUrl || config.appUrl;
      const contentHtml = `
    ${(0, email_components_1.renderEmailHeading)("Email verified successfully", "Your email address is now confirmed.")}
    <p style="margin: 0 0 16px 0;">
      Hi ${(0, email_utils_1.escapeHtml)(data.displayName)},
    </p>
    <p style="margin: 0 0 16px 0;">
      Your email address <strong>${(0, email_utils_1.escapeHtml)(data.email)}</strong> has been verified. Your Artha account is fully active and ready to use.
    </p>

    ${(0, email_components_1.renderCtaButton)("Open Artha", appUrl)}

    ${(0, email_components_1.renderInfoPanel)("Your account is secured with rotating session tokens. You can also configure Biometric or PIN unlock in Account Settings.", "success")}
  `;
      const text = [
        `Hi ${data.displayName},`,
        "",
        `Your email address (${data.email}) has been successfully verified.`,
        "Your Artha account is fully active.",
        "",
        `Open Artha: ${appUrl}`,
        "",
        "Thank you for choosing Artha."
      ].join("\n");
      const html = (0, email_layout_1.renderEmailLayout)({
        title: subject,
        preheader,
        contentHtml,
        config
      });
      return { subject, preheader, html, text };
    }
    function renderPasswordResetTemplate(data, config) {
      const subject = "Reset your Artha password";
      const preheader = `Your reset code expires in ${data.expiresInMinutes} minutes.`;
      const resetUrl = data.resetUrl;
      const contentHtml = `
    ${(0, email_components_1.renderEmailHeading)("Reset your password", "We received a request to reset your Artha password.")}
    <p style="margin: 0 0 8px 0;">
      Hi ${(0, email_utils_1.escapeHtml)(data.displayName)},
    </p>
    <p style="margin: 0 0 16px 0;">
      We received a request to reset the password for your Artha account. Enter the 6-digit code below in the Artha app to choose a new password:
    </p>

    ${(0, email_components_1.renderOtpBox)(data.resetToken, `Expires in ${data.expiresInMinutes} minutes. Single-use only.`)}

    ${resetUrl ? `<div style="text-align: center; margin: 16px 0 24px 0;">
             <p style="font-size: 13px; color: #64748B; margin-bottom: 8px;">Or click the button below to continue:</p>
             ${(0, email_components_1.renderCtaButton)("Reset Password", resetUrl)}
           </div>` : ""}

    ${(0, email_components_1.renderInfoPanel)("If you did not request a password reset, you can safely ignore this email. Your current password remains secure and unchanged.", "security")}
  `;
      const text = [
        `Hi ${data.displayName},`,
        "",
        "We received a request to reset your Artha account password.",
        `Your password reset code is: ${data.resetToken}`,
        `This code expires in ${data.expiresInMinutes} minutes and can be used once.`,
        "",
        resetUrl ? `Or visit: ${resetUrl}

` : "",
        "If you did not request a password reset, no action is needed. Your password remains unchanged."
      ].join("\n");
      const html = (0, email_layout_1.renderEmailLayout)({
        title: subject,
        preheader,
        contentHtml,
        config
      });
      return { subject, preheader, html, text };
    }
    function renderPasswordChangedTemplate(data, config) {
      const subject = "Your Artha password was changed";
      const preheader = "Your account password has been updated.";
      const dateStr = data.changedAt ? (0, email_utils_1.formatEmailDate)(data.changedAt) : "Just now";
      const contentHtml = `
    ${(0, email_components_1.renderEmailHeading)("Password updated", "Your account security credentials were changed.")}
    <p style="margin: 0 0 16px 0;">
      Hi ${(0, email_utils_1.escapeHtml)(data.displayName)},
    </p>
    <p style="margin: 0 0 16px 0;">
      Your Artha account password was successfully updated on <strong>${(0, email_utils_1.escapeHtml)(dateStr)}</strong>.
    </p>
    <p style="margin: 0 0 16px 0;">
      For your security, all active sessions and signed-in devices have been logged out. You can now log back in using your new password.
    </p>

    ${(0, email_components_1.renderInfoPanel)(`If you did not make this change, please contact Artha Support immediately at ${config.supportEmail} to secure your account.`, "warning")}
  `;
      const text = [
        `Hi ${data.displayName},`,
        "",
        `Your Artha account password was successfully changed (${dateStr}).`,
        "All existing sessions have been signed out for your protection.",
        "",
        `If you did not make this change, contact Artha Support immediately at ${config.supportEmail}.`
      ].join("\n");
      const html = (0, email_layout_1.renderEmailLayout)({
        title: subject,
        preheader,
        contentHtml,
        config
      });
      return { subject, preheader, html, text };
    }
    function renderNewSignInTemplate(data, config) {
      const subject = "New sign-in to your Artha account";
      const preheader = "A new device signed in to your Artha account.";
      const dateStr = data.signedInAt ? (0, email_utils_1.formatEmailDate)(data.signedInAt) : (0, email_utils_1.formatEmailDate)(/* @__PURE__ */ new Date());
      const rows = [
        { label: "Time (UTC)", value: dateStr },
        { label: "Device / Client", value: data.deviceName || "Mobile App" },
        { label: "Platform", value: data.platform || "Unknown" },
        ...data.ipAddress ? [{ label: "IP Address", value: data.ipAddress }] : []
      ];
      const contentHtml = `
    ${(0, email_components_1.renderEmailHeading)("New sign-in detected", "We noticed a new login to your Artha account.")}
    <p style="margin: 0 0 16px 0;">
      Hi ${(0, email_utils_1.escapeHtml)(data.displayName)},
    </p>
    <p style="margin: 0 0 16px 0;">
      Your Artha account was recently signed into from a new device or session.
    </p>

    ${(0, email_components_1.renderDetailsTable)(rows)}

    <p style="margin: 16px 0 0 0; font-size: 14px; color: #475569;">
      If this was you, no action is required.
    </p>

    ${(0, email_components_1.renderInfoPanel)(`If you do not recognize this activity, please change your password immediately and review active sessions in Account Settings, or email ${config.supportEmail}.`, "security")}
  `;
      const text = [
        `Hi ${data.displayName},`,
        "",
        "A new sign-in was detected on your Artha account:",
        `- Time: ${dateStr}`,
        `- Device: ${data.deviceName || "Mobile App"}`,
        `- Platform: ${data.platform || "Unknown"}`,
        ...data.ipAddress ? [`- IP Address: ${data.ipAddress}`] : [],
        "",
        `If this was not you, change your password immediately and contact ${config.supportEmail}.`
      ].join("\n");
      const html = (0, email_layout_1.renderEmailLayout)({
        title: subject,
        preheader,
        contentHtml,
        config
      });
      return { subject, preheader, html, text };
    }
    function renderEmailChangedTemplate(data, config) {
      const subject = "Your Artha email address was changed";
      const preheader = "Your account email address has been updated.";
      const dateStr = data.changedAt ? (0, email_utils_1.formatEmailDate)(data.changedAt) : (0, email_utils_1.formatEmailDate)(/* @__PURE__ */ new Date());
      const rows = [
        { label: "Previous Email", value: data.oldEmail },
        { label: "New Email", value: data.newEmail, isBold: true },
        { label: "Date & Time", value: dateStr }
      ];
      const contentHtml = `
    ${(0, email_components_1.renderEmailHeading)("Email address updated", "Your primary login email address was changed.")}
    <p style="margin: 0 0 16px 0;">
      Hi ${(0, email_utils_1.escapeHtml)(data.displayName)},
    </p>
    <p style="margin: 0 0 16px 0;">
      The email address associated with your Artha account was recently changed.
    </p>

    ${(0, email_components_1.renderDetailsTable)(rows)}

    ${(0, email_components_1.renderInfoPanel)(`If you did not request this change, please contact ${config.supportEmail} immediately to secure your account and restore access.`, "warning")}
  `;
      const text = [
        `Hi ${data.displayName},`,
        "",
        "Your Artha account email address was changed.",
        `- Previous Email: ${data.oldEmail}`,
        `- New Email: ${data.newEmail}`,
        `- Date: ${dateStr}`,
        "",
        `If you did not authorize this, contact ${config.supportEmail} immediately.`
      ].join("\n");
      const html = (0, email_layout_1.renderEmailLayout)({
        title: subject,
        preheader,
        contentHtml,
        config
      });
      return { subject, preheader, html, text };
    }
    function renderGroupInvitationTemplate(data, config) {
      const subject = "You've been invited to an Artha expense group";
      const preheader = `${data.inviterName} invited you to join "${data.groupName}" on Artha.`;
      const inviteUrl = data.inviteUrl || config.appUrl;
      const rows = [
        { label: "Group Name", value: data.groupName, isBold: true },
        { label: "Invited By", value: data.inviterName },
        { label: "Assigned Role", value: data.role || "Member" },
        ...data.expiresInDays ? [{ label: "Invitation Validity", value: `${data.expiresInDays} days` }] : []
      ];
      const contentHtml = `
    ${(0, email_components_1.renderEmailHeading)("Group Expense Invitation", `${data.inviterName} invited you to collaborate on Artha.`)}
    <p style="margin: 0 0 16px 0;">
      Hi ${(0, email_utils_1.escapeHtml)(data.recipientName)},
    </p>
    <p style="margin: 0 0 16px 0;">
      You have been invited to join the expense group <strong>${(0, email_utils_1.escapeHtml)(data.groupName)}</strong>. On Artha, group members can record shared expenses, track balances in real-time, and settle up easily.
    </p>

    ${(0, email_components_1.renderDetailsTable)(rows)}

    ${(0, email_components_1.renderCtaButton)("View Invitation", inviteUrl)}

    <p style="font-size: 13px; color: #64748B; margin: 16px 0 0 0;">
      If you already have the Artha app installed on iOS or Android, opening this link will launch the app directly.
    </p>
  `;
      const text = [
        `Hi ${data.recipientName},`,
        "",
        `${data.inviterName} invited you to join the expense group "${data.groupName}" on Artha.`,
        `- Group Name: ${data.groupName}`,
        `- Invited By: ${data.inviterName}`,
        `- Role: ${data.role || "Member"}`,
        "",
        `Open invitation: ${inviteUrl}`,
        "",
        "On Artha, group members can record shared expenses, view balances, and settle up easily."
      ].join("\n");
      const html = (0, email_layout_1.renderEmailLayout)({
        title: subject,
        preheader,
        contentHtml,
        config
      });
      return { subject, preheader, html, text };
    }
    function renderExpenseAddedTemplate(data, config) {
      const formattedAmount = (0, email_utils_1.formatEmailCurrency)(data.amount, data.currency);
      const subject = "A new expense was added to your Artha group";
      const preheader = `${data.addedByName} added ${data.merchant} (${formattedAmount}) in ${data.groupName}.`;
      const viewUrl = data.viewUrl || config.appUrl;
      const rows = [
        { label: "Group", value: data.groupName },
        { label: "Merchant", value: data.merchant, isBold: true },
        { label: "Category", value: data.category },
        { label: "Total Amount", value: formattedAmount, isBold: true },
        { label: "Paid By", value: data.addedByName },
        ...data.splitShareAmount !== void 0 ? [
          {
            label: "Your Share",
            value: (0, email_utils_1.formatEmailCurrency)(data.splitShareAmount, data.currency),
            isBold: true
          }
        ] : [],
        ...data.notes ? [{ label: "Notes", value: data.notes }] : []
      ];
      const contentHtml = `
    ${(0, email_components_1.renderEmailHeading)("New Group Expense", `Recorded in ${data.groupName}`)}
    <p style="margin: 0 0 16px 0;">
      Hi ${(0, email_utils_1.escapeHtml)(data.recipientName)},
    </p>
    <p style="margin: 0 0 16px 0;">
      <strong>${(0, email_utils_1.escapeHtml)(data.addedByName)}</strong> added a new expense to <strong>${(0, email_utils_1.escapeHtml)(data.groupName)}</strong>.
    </p>

    ${(0, email_components_1.renderDetailsTable)(rows)}

    ${(0, email_components_1.renderCtaButton)("View Expense", viewUrl)}
  `;
      const text = [
        `Hi ${data.recipientName},`,
        "",
        `A new expense was added in "${data.groupName}" by ${data.addedByName}:`,
        `- Merchant: ${data.merchant}`,
        `- Category: ${data.category}`,
        `- Total Amount: ${formattedAmount}`,
        ...data.splitShareAmount !== void 0 ? [
          `- Your Share: ${(0, email_utils_1.formatEmailCurrency)(data.splitShareAmount, data.currency)}`
        ] : [],
        ...data.notes ? [`- Notes: ${data.notes}`] : [],
        "",
        `View in Artha: ${viewUrl}`
      ].join("\n");
      const html = (0, email_layout_1.renderEmailLayout)({
        title: subject,
        preheader,
        contentHtml,
        config
      });
      return { subject, preheader, html, text };
    }
    function renderSettlementRecordedTemplate(data, config) {
      const formattedAmount = (0, email_utils_1.formatEmailCurrency)(data.amount, data.currency);
      const subject = "Your Artha expense settlement is updated";
      const preheader = `A settlement of ${formattedAmount} has been recorded in Artha.`;
      const viewUrl = data.viewUrl || config.appUrl;
      const rows = [
        { label: "Amount", value: formattedAmount, isBold: true },
        { label: "Status", value: data.status },
        ...data.groupName ? [{ label: "Group", value: data.groupName }] : [],
        ...data.payerName ? [{ label: "Paid By", value: data.payerName }] : [],
        ...data.payeeName ? [{ label: "Paid To", value: data.payeeName }] : []
      ];
      const contentHtml = `
    ${(0, email_components_1.renderEmailHeading)("Settlement Updated", "A settlement transaction was recorded.")}
    <p style="margin: 0 0 16px 0;">
      Hi ${(0, email_utils_1.escapeHtml)(data.recipientName)},
    </p>
    <p style="margin: 0 0 16px 0;">
      A shared expense settlement has been updated in Artha.
    </p>

    ${(0, email_components_1.renderDetailsTable)(rows)}

    ${(0, email_components_1.renderCtaButton)("View Settlement", viewUrl)}

    ${(0, email_components_1.renderInfoPanel)("Note: This is an internal expense tracking record recorded within Artha. It does not represent an automated bank transfer.", "info")}
  `;
      const text = [
        `Hi ${data.recipientName},`,
        "",
        "A settlement has been recorded in Artha:",
        `- Amount: ${formattedAmount}`,
        `- Status: ${data.status}`,
        ...data.groupName ? [`- Group: ${data.groupName}`] : [],
        ...data.payerName ? [`- Paid By: ${data.payerName}`] : [],
        ...data.payeeName ? [`- Paid To: ${data.payeeName}`] : [],
        "",
        `View in Artha: ${viewUrl}`,
        "",
        "Note: This is an expense-tracking record logged in Artha and does not represent a direct bank transfer."
      ].join("\n");
      const html = (0, email_layout_1.renderEmailLayout)({
        title: subject,
        preheader,
        contentHtml,
        config
      });
      return { subject, preheader, html, text };
    }
    function renderExpenseReminderTemplate(data, config) {
      const formattedAmount = (0, email_utils_1.formatEmailCurrency)(data.outstandingAmount, data.currency);
      const subject = "A reminder about your shared expenses";
      const preheader = `You have an outstanding balance in ${data.groupName}.`;
      const viewUrl = data.viewUrl || config.appUrl;
      const rows = [
        { label: "Group", value: data.groupName, isBold: true },
        { label: "Outstanding Balance", value: formattedAmount, isBold: true }
      ];
      const contentHtml = `
    ${(0, email_components_1.renderEmailHeading)("Expense Balance Reminder", `Shared balance for ${data.groupName}`)}
    <p style="margin: 0 0 16px 0;">
      Hi ${(0, email_utils_1.escapeHtml)(data.recipientName)},
    </p>
    <p style="margin: 0 0 16px 0;">
      This is a friendly reminder regarding your pending balance in <strong>${(0, email_utils_1.escapeHtml)(data.groupName)}</strong>.
    </p>

    ${(0, email_components_1.renderDetailsTable)(rows)}

    ${(0, email_components_1.renderCtaButton)("Review Group Expenses", viewUrl)}

    <p style="font-size: 13px; color: #64748B; margin: 16px 0 0 0;">
      You can review transaction breakdowns and settle balances directly in Artha.
    </p>
  `;
      const text = [
        `Hi ${data.recipientName},`,
        "",
        `This is a friendly reminder regarding your pending balance in "${data.groupName}".`,
        `- Outstanding Balance: ${formattedAmount}`,
        "",
        `Review in Artha: ${viewUrl}`
      ].join("\n");
      const html = (0, email_layout_1.renderEmailLayout)({
        title: subject,
        preheader,
        contentHtml,
        config
      });
      return { subject, preheader, html, text };
    }
    function renderAccountDeletedTemplate(data, config) {
      const subject = "Your Artha account was closed";
      const preheader = "Your account and personal data have been deleted.";
      const dateStr = data.effectiveDate ? (0, email_utils_1.formatEmailDate)(data.effectiveDate) : (0, email_utils_1.formatEmailDate)(/* @__PURE__ */ new Date());
      const contentHtml = `
    ${(0, email_components_1.renderEmailHeading)("Account Closed", "Your Artha account has been permanently deleted.")}
    <p style="margin: 0 0 16px 0;">
      Hi ${(0, email_utils_1.escapeHtml)(data.displayName)},
    </p>
    <p style="margin: 0 0 16px 0;">
      This email confirms that your Artha account was closed on <strong>${(0, email_utils_1.escapeHtml)(dateStr)}</strong>.
    </p>
    <p style="margin: 0 0 16px 0;">
      In accordance with our data policy, your active sessions have been revoked and your personal data has been deleted from our systems.
    </p>

    ${(0, email_components_1.renderInfoPanel)(`If this was done in error or you have questions, please contact our support team at ${config.supportEmail}.`, "info")}
  `;
      const text = [
        `Hi ${data.displayName},`,
        "",
        `Your Artha account was closed on ${dateStr}.`,
        "Your active sessions have been revoked and personal records removed.",
        "",
        `If you have questions, reach us at ${config.supportEmail}.`,
        "",
        "Thank you for using Artha."
      ].join("\n");
      const html = (0, email_layout_1.renderEmailLayout)({
        title: subject,
        preheader,
        contentHtml,
        config
      });
      return { subject, preheader, html, text };
    }
  }
});

// dist/email/email-renderer.service.js
var require_email_renderer_service = __commonJS({
  "dist/email/email-renderer.service.js"(exports) {
    "use strict";
    var __decorate = exports && exports.__decorate || function(decorators, target, key, desc) {
      var c = arguments.length, r = c < 3 ? target : desc === null ? desc = Object.getOwnPropertyDescriptor(target, key) : desc, d;
      if (typeof Reflect === "object" && typeof Reflect.decorate === "function") r = Reflect.decorate(decorators, target, key, desc);
      else for (var i = decorators.length - 1; i >= 0; i--) if (d = decorators[i]) r = (c < 3 ? d(r) : c > 3 ? d(target, key, r) : d(target, key)) || r;
      return c > 3 && r && Object.defineProperty(target, key, r), r;
    };
    var __metadata = exports && exports.__metadata || function(k, v) {
      if (typeof Reflect === "object" && typeof Reflect.metadata === "function") return Reflect.metadata(k, v);
    };
    Object.defineProperty(exports, "__esModule", { value: true });
    exports.EmailRendererService = void 0;
    var common_1 = __require("@nestjs/common");
    var config_1 = __require("@nestjs/config");
    var email_templates_1 = require_email_templates();
    var email_tokens_1 = require_email_tokens();
    var EmailRendererService = class EmailRendererService {
      configService;
      config;
      constructor(configService) {
        this.configService = configService;
        const tokens = email_tokens_1.EMAIL_DESIGN_TOKENS;
        this.config = {
          appName: this.configService.get("APP_NAME") || tokens.branding.appName,
          appUrl: this.configService.get("APP_URL") || tokens.branding.defaultAppUrl,
          supportEmail: this.configService.get("SUPPORT_EMAIL") || tokens.branding.defaultSupportEmail,
          logoUrl: this.configService.get("EMAIL_LOGO_URL") || tokens.branding.defaultLogoUrl
        };
      }
      getConfig() {
        return { ...this.config };
      }
      render(templateKey, data) {
        switch (templateKey) {
          case "welcome":
            return (0, email_templates_1.renderWelcomeTemplate)(data, this.config);
          case "verification_otp":
            return (0, email_templates_1.renderVerificationOtpTemplate)(data, this.config);
          case "verification_confirmed":
            return (0, email_templates_1.renderVerificationConfirmedTemplate)(data, this.config);
          case "password_reset":
            return (0, email_templates_1.renderPasswordResetTemplate)(data, this.config);
          case "password_changed":
            return (0, email_templates_1.renderPasswordChangedTemplate)(data, this.config);
          case "new_sign_in":
            return (0, email_templates_1.renderNewSignInTemplate)(data, this.config);
          case "email_changed":
            return (0, email_templates_1.renderEmailChangedTemplate)(data, this.config);
          case "group_invitation":
            return (0, email_templates_1.renderGroupInvitationTemplate)(data, this.config);
          case "expense_added":
            return (0, email_templates_1.renderExpenseAddedTemplate)(data, this.config);
          case "settlement_recorded":
            return (0, email_templates_1.renderSettlementRecordedTemplate)(data, this.config);
          case "expense_reminder":
            return (0, email_templates_1.renderExpenseReminderTemplate)(data, this.config);
          case "account_deleted":
            return (0, email_templates_1.renderAccountDeletedTemplate)(data, this.config);
          default:
            throw new Error(`Unknown email template: ${String(templateKey)}`);
        }
      }
      getSamplePreviewData(templateKey) {
        const samples = {
          welcome: {
            displayName: "Priya Sharma",
            email: "priya.sharma@example.com",
            exploreUrl: "https://artha.app/app"
          },
          verification_otp: {
            displayName: "Priya Sharma",
            otp: "482910",
            expiresInMinutes: 10
          },
          verification_confirmed: {
            displayName: "Priya Sharma",
            email: "priya.sharma@example.com",
            appUrl: "https://artha.app/app"
          },
          password_reset: {
            displayName: "Priya Sharma",
            resetToken: "931084",
            expiresInMinutes: 30,
            resetUrl: "https://artha.app/reset-password?token=931084"
          },
          password_changed: {
            displayName: "Priya Sharma",
            changedAt: /* @__PURE__ */ new Date(),
            securityUrl: "https://artha.app/settings/security"
          },
          new_sign_in: {
            displayName: "Priya Sharma",
            deviceName: "iPhone 15 Pro",
            platform: "iOS 18.2",
            ipAddress: "103.21.124.89",
            signedInAt: /* @__PURE__ */ new Date(),
            securityUrl: "https://artha.app/settings/security"
          },
          email_changed: {
            displayName: "Priya Sharma",
            oldEmail: "priya.old@example.com",
            newEmail: "priya.sharma@example.com",
            changedAt: /* @__PURE__ */ new Date()
          },
          group_invitation: {
            recipientName: "Aarav Patel",
            inviterName: "Priya Sharma",
            groupName: "Goa Trip 2026",
            role: "Member",
            inviteUrl: "https://artha.app/groups/goa-2026",
            expiresInDays: 7
          },
          expense_added: {
            recipientName: "Aarav Patel",
            groupName: "Goa Trip 2026",
            addedByName: "Priya Sharma",
            merchant: "Fisherman\u2019s Wharf Restaurant",
            category: "Food & Dining",
            amount: 3450,
            currency: "INR",
            splitShareAmount: 862.5,
            notes: "Seafood dinner with team drinks",
            viewUrl: "https://artha.app/expenses/rec_12345"
          },
          settlement_recorded: {
            recipientName: "Aarav Patel",
            groupName: "Flat 402 Expenses",
            amount: 1500,
            currency: "INR",
            status: "RECORDED",
            payerName: "Aarav Patel",
            payeeName: "Rohan Verma",
            viewUrl: "https://artha.app/groups/flat-402"
          },
          expense_reminder: {
            recipientName: "Aarav Patel",
            groupName: "Flat 402 Expenses",
            outstandingAmount: 2400,
            currency: "INR",
            viewUrl: "https://artha.app/groups/flat-402"
          },
          account_deleted: {
            displayName: "Priya Sharma",
            effectiveDate: /* @__PURE__ */ new Date(),
            supportEmail: "aartha.app@gmail.com"
          }
        };
        return samples[templateKey];
      }
      getAllTemplateKeys() {
        return [
          "welcome",
          "verification_otp",
          "verification_confirmed",
          "password_reset",
          "password_changed",
          "new_sign_in",
          "email_changed",
          "group_invitation",
          "expense_added",
          "settlement_recorded",
          "expense_reminder",
          "account_deleted"
        ];
      }
    };
    exports.EmailRendererService = EmailRendererService;
    exports.EmailRendererService = EmailRendererService = __decorate([
      (0, common_1.Injectable)(),
      __metadata("design:paramtypes", [config_1.ConfigService])
    ], EmailRendererService);
  }
});

// dist/auth/mail.service.js
var require_mail_service = __commonJS({
  "dist/auth/mail.service.js"(exports) {
    "use strict";
    var __createBinding = exports && exports.__createBinding || (Object.create ? (function(o, m, k, k2) {
      if (k2 === void 0) k2 = k;
      var desc = Object.getOwnPropertyDescriptor(m, k);
      if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
        desc = { enumerable: true, get: function() {
          return m[k];
        } };
      }
      Object.defineProperty(o, k2, desc);
    }) : (function(o, m, k, k2) {
      if (k2 === void 0) k2 = k;
      o[k2] = m[k];
    }));
    var __setModuleDefault = exports && exports.__setModuleDefault || (Object.create ? (function(o, v) {
      Object.defineProperty(o, "default", { enumerable: true, value: v });
    }) : function(o, v) {
      o["default"] = v;
    });
    var __decorate = exports && exports.__decorate || function(decorators, target, key, desc) {
      var c = arguments.length, r = c < 3 ? target : desc === null ? desc = Object.getOwnPropertyDescriptor(target, key) : desc, d;
      if (typeof Reflect === "object" && typeof Reflect.decorate === "function") r = Reflect.decorate(decorators, target, key, desc);
      else for (var i = decorators.length - 1; i >= 0; i--) if (d = decorators[i]) r = (c < 3 ? d(r) : c > 3 ? d(target, key, r) : d(target, key)) || r;
      return c > 3 && r && Object.defineProperty(target, key, r), r;
    };
    var __importStar = exports && exports.__importStar || /* @__PURE__ */ (function() {
      var ownKeys = function(o) {
        ownKeys = Object.getOwnPropertyNames || function(o2) {
          var ar = [];
          for (var k in o2) if (Object.prototype.hasOwnProperty.call(o2, k)) ar[ar.length] = k;
          return ar;
        };
        return ownKeys(o);
      };
      return function(mod) {
        if (mod && mod.__esModule) return mod;
        var result = {};
        if (mod != null) {
          for (var k = ownKeys(mod), i = 0; i < k.length; i++) if (k[i] !== "default") __createBinding(result, mod, k[i]);
        }
        __setModuleDefault(result, mod);
        return result;
      };
    })();
    var __metadata = exports && exports.__metadata || function(k, v) {
      if (typeof Reflect === "object" && typeof Reflect.metadata === "function") return Reflect.metadata(k, v);
    };
    var MailService_1;
    Object.defineProperty(exports, "__esModule", { value: true });
    exports.MailService = void 0;
    var common_1 = __require("@nestjs/common");
    var config_1 = __require("@nestjs/config");
    var nodemailer = __importStar(__require("nodemailer"));
    var email_renderer_service_1 = require_email_renderer_service();
    var MailService = MailService_1 = class MailService {
      configService;
      renderer;
      logger = new common_1.Logger(MailService_1.name);
      transporter = null;
      localOutbox = [];
      constructor(configService, renderer) {
        this.configService = configService;
        this.renderer = renderer;
        const provider = this.configService.get("EMAIL_PROVIDER", { infer: true });
        const smtpUser = this.configService.get("SMTP_USER", { infer: true });
        const smtpPass = this.configService.get("SMTP_PASS", { infer: true });
        const nodeEnv = this.configService.get("NODE_ENV", { infer: true });
        if (provider === "smtp" && smtpUser && smtpPass && nodeEnv !== "test") {
          this.transporter = nodemailer.createTransport({
            host: this.configService.get("SMTP_HOST", { infer: true }),
            port: this.configService.get("SMTP_PORT", { infer: true }),
            secure: this.configService.get("SMTP_SECURE", { infer: true }),
            auth: {
              user: smtpUser,
              pass: smtpPass
            }
          });
        }
      }
      async sendVerificationOtpEmail(params) {
        const rendered = this.renderer.render("verification_otp", {
          displayName: params.displayName,
          otp: params.otp,
          expiresInMinutes: params.expiresInMinutes
        });
        await this.deliver({
          to: params.to,
          subject: rendered.subject,
          html: rendered.html,
          text: rendered.text,
          kind: "OTP_VERIFICATION",
          secretForTestOutbox: params.otp
        });
      }
      async sendPasswordResetEmail(params) {
        const rendered = this.renderer.render("password_reset", {
          displayName: params.displayName,
          resetToken: params.resetToken,
          expiresInMinutes: params.expiresInMinutes,
          resetUrl: params.resetUrl
        });
        await this.deliver({
          to: params.to,
          subject: rendered.subject,
          html: rendered.html,
          text: rendered.text,
          kind: "PASSWORD_RESET",
          secretForTestOutbox: params.resetToken
        });
      }
      async sendPasswordResetCompletedEmail(params) {
        const rendered = this.renderer.render("password_changed", {
          displayName: params.displayName,
          changedAt: params.changedAt,
          securityUrl: params.securityUrl
        });
        await this.deliver({
          to: params.to,
          subject: rendered.subject,
          html: rendered.html,
          text: rendered.text,
          kind: "PASSWORD_RESET_CONFIRMATION"
        });
      }
      async sendWelcomeEmail(params) {
        const rendered = this.renderer.render("welcome", {
          displayName: params.displayName,
          email: params.email,
          exploreUrl: params.exploreUrl
        });
        await this.deliver({
          to: params.to,
          subject: rendered.subject,
          html: rendered.html,
          text: rendered.text,
          kind: "WELCOME"
        });
      }
      async sendEmailVerificationConfirmedEmail(params) {
        const rendered = this.renderer.render("verification_confirmed", {
          displayName: params.displayName,
          email: params.email,
          appUrl: params.appUrl
        });
        await this.deliver({
          to: params.to,
          subject: rendered.subject,
          html: rendered.html,
          text: rendered.text,
          kind: "EMAIL_VERIFIED_CONFIRMATION"
        });
      }
      async sendNewSignInEmail(params) {
        const rendered = this.renderer.render("new_sign_in", {
          displayName: params.displayName,
          deviceName: params.deviceName,
          platform: params.platform,
          ipAddress: params.ipAddress,
          signedInAt: params.signedInAt,
          securityUrl: params.securityUrl
        });
        await this.deliver({
          to: params.to,
          subject: rendered.subject,
          html: rendered.html,
          text: rendered.text,
          kind: "NEW_SIGN_IN"
        });
      }
      async sendEmailChangedEmail(params) {
        const rendered = this.renderer.render("email_changed", {
          displayName: params.displayName,
          oldEmail: params.oldEmail,
          newEmail: params.newEmail,
          changedAt: params.changedAt,
          securityUrl: params.securityUrl
        });
        await this.deliver({
          to: params.to,
          subject: rendered.subject,
          html: rendered.html,
          text: rendered.text,
          kind: "EMAIL_CHANGED"
        });
      }
      async sendGroupInvitationEmail(params) {
        const rendered = this.renderer.render("group_invitation", {
          recipientName: params.recipientName,
          inviterName: params.inviterName,
          groupName: params.groupName,
          role: params.role,
          inviteUrl: params.inviteUrl,
          expiresInDays: params.expiresInDays
        });
        await this.deliver({
          to: params.to,
          subject: rendered.subject,
          html: rendered.html,
          text: rendered.text,
          kind: "GROUP_INVITATION"
        });
      }
      async sendExpenseAddedEmail(params) {
        const rendered = this.renderer.render("expense_added", {
          recipientName: params.recipientName,
          groupName: params.groupName,
          addedByName: params.addedByName,
          merchant: params.merchant,
          category: params.category,
          amount: params.amount,
          currency: params.currency,
          splitShareAmount: params.splitShareAmount,
          notes: params.notes,
          viewUrl: params.viewUrl
        });
        await this.deliver({
          to: params.to,
          subject: rendered.subject,
          html: rendered.html,
          text: rendered.text,
          kind: "EXPENSE_ADDED"
        });
      }
      async sendSettlementRecordedEmail(params) {
        const rendered = this.renderer.render("settlement_recorded", {
          recipientName: params.recipientName,
          groupName: params.groupName,
          amount: params.amount,
          currency: params.currency,
          status: params.status,
          payerName: params.payerName,
          payeeName: params.payeeName,
          viewUrl: params.viewUrl
        });
        await this.deliver({
          to: params.to,
          subject: rendered.subject,
          html: rendered.html,
          text: rendered.text,
          kind: "SETTLEMENT_RECORDED"
        });
      }
      async sendExpenseReminderEmail(params) {
        const rendered = this.renderer.render("expense_reminder", {
          recipientName: params.recipientName,
          groupName: params.groupName,
          outstandingAmount: params.outstandingAmount,
          currency: params.currency,
          viewUrl: params.viewUrl
        });
        await this.deliver({
          to: params.to,
          subject: rendered.subject,
          html: rendered.html,
          text: rendered.text,
          kind: "EXPENSE_REMINDER"
        });
      }
      async sendAccountDeletedEmail(params) {
        const rendered = this.renderer.render("account_deleted", {
          displayName: params.displayName,
          effectiveDate: params.effectiveDate,
          supportEmail: params.supportEmail
        });
        await this.deliver({
          to: params.to,
          subject: rendered.subject,
          html: rendered.html,
          text: rendered.text,
          kind: "ACCOUNT_DELETED"
        });
      }
      async deliver(params) {
        const nodeEnv = this.configService.get("NODE_ENV", { infer: true });
        const from = this.configService.get("EMAIL_FROM", { infer: true });
        if (nodeEnv !== "production") {
          if (this.localOutbox.length >= 200) {
            this.localOutbox.shift();
          }
          this.localOutbox.push({
            to: params.to.toLowerCase(),
            subject: params.subject,
            kind: params.kind,
            sentAt: /* @__PURE__ */ new Date(),
            html: params.html,
            text: params.text,
            testOnlySecret: params.secretForTestOutbox
          });
        }
        if (this.transporter && nodeEnv !== "test") {
          try {
            await this.transporter.sendMail({
              from,
              to: params.to,
              subject: params.subject,
              html: params.html,
              text: params.text
            });
            return;
          } catch {
            if (nodeEnv === "production") {
              throw new Error("Transactional email delivery failed.");
            }
            this.logger.warn(`SMTP delivery failed in ${nodeEnv} mode; message stored in local outbox (kind=${params.kind}).`);
          }
        }
      }
      getLatestTestOutboxMessage(email, kind) {
        const nodeEnv = this.configService.get("NODE_ENV", { infer: true });
        if (nodeEnv === "production") {
          throw new Error("Test outbox is strictly disabled in production.");
        }
        const normalized = email.trim().toLowerCase();
        for (let i = this.localOutbox.length - 1; i >= 0; i--) {
          const msg = this.localOutbox[i];
          if (msg.to === normalized && (!kind || msg.kind === kind)) {
            return msg;
          }
        }
        return void 0;
      }
      clearTestOutbox() {
        this.localOutbox.length = 0;
      }
    };
    exports.MailService = MailService;
    exports.MailService = MailService = MailService_1 = __decorate([
      (0, common_1.Injectable)(),
      __metadata("design:paramtypes", [
        config_1.ConfigService,
        email_renderer_service_1.EmailRendererService
      ])
    ], MailService);
  }
});

// dist/auth/oauth-verifier.service.js
var require_oauth_verifier_service = __commonJS({
  "dist/auth/oauth-verifier.service.js"(exports) {
    "use strict";
    var __decorate = exports && exports.__decorate || function(decorators, target, key, desc) {
      var c = arguments.length, r = c < 3 ? target : desc === null ? desc = Object.getOwnPropertyDescriptor(target, key) : desc, d;
      if (typeof Reflect === "object" && typeof Reflect.decorate === "function") r = Reflect.decorate(decorators, target, key, desc);
      else for (var i = decorators.length - 1; i >= 0; i--) if (d = decorators[i]) r = (c < 3 ? d(r) : c > 3 ? d(target, key, r) : d(target, key)) || r;
      return c > 3 && r && Object.defineProperty(target, key, r), r;
    };
    var __metadata = exports && exports.__metadata || function(k, v) {
      if (typeof Reflect === "object" && typeof Reflect.metadata === "function") return Reflect.metadata(k, v);
    };
    Object.defineProperty(exports, "__esModule", { value: true });
    exports.OAuthVerifierService = void 0;
    var common_1 = __require("@nestjs/common");
    var config_1 = __require("@nestjs/config");
    var client_1 = __require("@prisma/client");
    var google_auth_library_1 = __require("google-auth-library");
    var jose_1 = __require("jose");
    var APPLE_JWKS_URL = new URL("https://appleid.apple.com/auth/keys");
    var OAuthVerifierService = class OAuthVerifierService {
      configService;
      googleClient = new google_auth_library_1.OAuth2Client();
      appleJwks = (0, jose_1.createRemoteJWKSet)(APPLE_JWKS_URL);
      constructor(configService) {
        this.configService = configService;
      }
      async verifyGoogleIdToken(idToken) {
        if (!idToken || typeof idToken !== "string" || idToken.trim().split(".").length !== 3) {
          throw new common_1.UnauthorizedException({
            errorCode: "INVALID_OAUTH_TOKEN",
            message: "Invalid Google identity token."
          });
        }
        const webClientId = this.configService.get("GOOGLE_WEB_CLIENT_ID", {
          infer: true
        });
        const allowedClientIds = this.configService.get("GOOGLE_OAUTH_CLIENT_IDS", {
          infer: true
        });
        const audiences = Array.from(new Set([webClientId, ...allowedClientIds ?? []].filter(Boolean)));
        if (audiences.length === 0) {
          throw new common_1.UnauthorizedException({
            errorCode: "OAUTH_PROVIDER_NOT_CONFIGURED",
            message: "Google Sign-In is not configured on the server (GOOGLE_WEB_CLIENT_ID / GOOGLE_OAUTH_CLIENT_IDS missing)."
          });
        }
        try {
          const ticket = await this.googleClient.verifyIdToken({
            idToken: idToken.trim(),
            audience: audiences
          });
          const payload = ticket.getPayload();
          if (!payload || !payload.sub) {
            throw new Error("Missing Google subject claim");
          }
          const validIssuers = /* @__PURE__ */ new Set([
            "accounts.google.com",
            "https://accounts.google.com"
          ]);
          if (!payload.iss || !validIssuers.has(payload.iss)) {
            throw new Error("Invalid Google token issuer");
          }
          const nowSeconds = Math.floor(Date.now() / 1e3);
          if (!payload.exp || payload.exp <= nowSeconds) {
            throw new Error("Google identity token has expired");
          }
          return {
            provider: client_1.AuthProvider.GOOGLE,
            providerSubject: payload.sub,
            email: payload.email ? payload.email.trim().toLowerCase() : null,
            emailVerified: payload.email_verified === true,
            displayName: payload.name?.trim() || null,
            avatarUrl: payload.picture?.trim() || null
          };
        } catch (err) {
          if (err instanceof common_1.UnauthorizedException) {
            throw err;
          }
          throw new common_1.UnauthorizedException({
            errorCode: "INVALID_OAUTH_TOKEN",
            message: "Google identity token verification failed."
          });
        }
      }
      async verifyAppleIdentityToken(params) {
        const { identityToken, fullName } = params;
        if (!identityToken || typeof identityToken !== "string" || identityToken.trim().split(".").length !== 3) {
          throw new common_1.UnauthorizedException({
            errorCode: "INVALID_OAUTH_TOKEN",
            message: "Invalid Apple identity token."
          });
        }
        const allowedClientIds = this.configService.get("APPLE_CLIENT_IDS", {
          infer: true
        });
        if (!allowedClientIds || allowedClientIds.length === 0) {
          throw new common_1.UnauthorizedException({
            errorCode: "OAUTH_PROVIDER_NOT_CONFIGURED",
            message: "Sign in with Apple is not configured on the server (APPLE_CLIENT_IDS missing)."
          });
        }
        try {
          const { payload } = await (0, jose_1.jwtVerify)(identityToken.trim(), this.appleJwks, {
            issuer: "https://appleid.apple.com",
            audience: allowedClientIds
          });
          if (!payload.sub || typeof payload.sub !== "string") {
            throw new Error("Missing Apple subject claim");
          }
          const email = typeof payload.email === "string" ? payload.email.trim().toLowerCase() : null;
          const emailVerifiedClaim = payload.email_verified;
          const emailVerified = emailVerifiedClaim === true || emailVerifiedClaim === "true";
          return {
            provider: client_1.AuthProvider.APPLE,
            providerSubject: payload.sub,
            email,
            emailVerified,
            displayName: fullName?.trim() || null,
            avatarUrl: null
          };
        } catch (err) {
          if (err instanceof common_1.UnauthorizedException) {
            throw err;
          }
          throw new common_1.UnauthorizedException({
            errorCode: "INVALID_OAUTH_TOKEN",
            message: "Apple identity token verification failed."
          });
        }
      }
    };
    exports.OAuthVerifierService = OAuthVerifierService;
    exports.OAuthVerifierService = OAuthVerifierService = __decorate([
      (0, common_1.Injectable)(),
      __metadata("design:paramtypes", [config_1.ConfigService])
    ], OAuthVerifierService);
  }
});

// dist/auth/auth.service.js
var require_auth_service = __commonJS({
  "dist/auth/auth.service.js"(exports) {
    "use strict";
    var __decorate = exports && exports.__decorate || function(decorators, target, key, desc) {
      var c = arguments.length, r = c < 3 ? target : desc === null ? desc = Object.getOwnPropertyDescriptor(target, key) : desc, d;
      if (typeof Reflect === "object" && typeof Reflect.decorate === "function") r = Reflect.decorate(decorators, target, key, desc);
      else for (var i = decorators.length - 1; i >= 0; i--) if (d = decorators[i]) r = (c < 3 ? d(r) : c > 3 ? d(target, key, r) : d(target, key)) || r;
      return c > 3 && r && Object.defineProperty(target, key, r), r;
    };
    var __metadata = exports && exports.__metadata || function(k, v) {
      if (typeof Reflect === "object" && typeof Reflect.metadata === "function") return Reflect.metadata(k, v);
    };
    var AuthService_1;
    Object.defineProperty(exports, "__esModule", { value: true });
    exports.AuthService = void 0;
    var common_1 = __require("@nestjs/common");
    var config_1 = __require("@nestjs/config");
    var jwt_1 = __require("@nestjs/jwt");
    var client_1 = __require("@prisma/client");
    var node_crypto_1 = __require("node:crypto");
    var cache_service_1 = require_cache_service();
    var security_logger_service_1 = require_security_logger_service();
    var local_calendar_1 = require_local_calendar();
    var prisma_service_1 = require_prisma_service();
    var crypto_service_1 = require_crypto_service();
    var mail_service_1 = require_mail_service();
    var oauth_verifier_service_1 = require_oauth_verifier_service();
    var DUMMY_ARGON2_HASH = "$argon2id$v=19$m=19456,t=2,p=1$c29tZXJhbmRvbXNhbHQxMjM0$K7G8W5vY2xN9pQ1rT4uV6wX8yZ0aB2cD4eF6gH8iJ0k";
    var MAX_PIN_ATTEMPTS = 5;
    var PIN_LOCKOUT_MINUTES = 15;
    var MAX_LOGIN_FAILURES_PER_ACCOUNT = 10;
    var LOGIN_FAILURE_WINDOW_MINUTES = 15;
    var AuthService = AuthService_1 = class AuthService {
      prisma;
      configService;
      jwtService;
      cryptoService;
      mailService;
      oauthVerifier;
      securityLogger;
      cache;
      logger = new common_1.Logger(AuthService_1.name);
      constructor(prisma, configService, jwtService, cryptoService, mailService, oauthVerifier, securityLogger, cache) {
        this.prisma = prisma;
        this.configService = configService;
        this.jwtService = jwtService;
        this.cryptoService = cryptoService;
        this.mailService = mailService;
        this.oauthVerifier = oauthVerifier;
        this.securityLogger = securityLogger;
        this.cache = cache;
      }
      enforcePasswordPolicy(password) {
        const minLength = this.configService.get("PASSWORD_MIN_LENGTH", {
          infer: true
        });
        if (!password || password.length < minLength) {
          throw new common_1.BadRequestException({
            errorCode: "WEAK_PASSWORD",
            message: `Password must be at least ${minLength} characters long.`
          });
        }
        const hasUpper = /[A-Z]/.test(password);
        const hasLower = /[a-z]/.test(password);
        const hasDigit = /\d/.test(password);
        const hasSymbol = /[^A-Za-z\d]/.test(password);
        if (!hasUpper || !hasLower || !hasDigit || !hasSymbol) {
          throw new common_1.BadRequestException({
            errorCode: "WEAK_PASSWORD",
            message: "Password must include uppercase, lowercase, number, and special character."
          });
        }
      }
      async register(dto, reqMeta) {
        const normalizedEmail = this.cryptoService.normalizeEmail(dto.email);
        const cleanEmail = dto.email.trim();
        const displayName = dto.displayName.trim();
        this.enforcePasswordPolicy(dto.password);
        const existing = await this.prisma.user.findUnique({
          where: { normalizedEmail }
        });
        const isReclaimableUnverified = existing !== null && existing.emailVerifiedAt === null && existing.status === client_1.UserStatus.UNVERIFIED && existing.deletedAt === null;
        if (existing && isReclaimableUnverified) {
          return this.reissueUnverifiedRegistration(existing, dto, reqMeta);
        }
        if (existing) {
          await this.securityLogger.record({
            eventType: "REGISTER_DUPLICATE_EMAIL",
            userId: existing.id,
            ipAddress: reqMeta.ipAddress,
            userAgent: reqMeta.userAgent,
            metadata: { normalizedEmail }
          });
          throw new common_1.ConflictException({
            errorCode: "EMAIL_ALREADY_REGISTERED",
            message: "An account with this email address already exists.",
            details: {
              requiresEmailVerification: existing.emailVerifiedAt === null
            }
          });
        }
        const passwordHash = await this.cryptoService.hashPassword(dto.password);
        const otp = this.cryptoService.generateSixDigitOtp();
        const otpHash = await this.cryptoService.hashSecret(otp);
        const otpExpiryMinutes = this.configService.get("OTP_EXPIRY_MINUTES", {
          infer: true
        });
        const maxAttempts = this.configService.get("OTP_MAX_ATTEMPTS", {
          infer: true
        });
        const resendCooldownSeconds = this.configService.get("OTP_RESEND_COOLDOWN_SECONDS", { infer: true });
        const now = /* @__PURE__ */ new Date();
        const expiresAt = new Date(now.getTime() + otpExpiryMinutes * 60 * 1e3);
        const resendAvailableAt = new Date(now.getTime() + resendCooldownSeconds * 1e3);
        const createdUser = await this.prisma.$transaction(async (tx) => {
          const user = await tx.user.create({
            data: {
              displayName,
              email: cleanEmail,
              normalizedEmail,
              passwordHash,
              status: client_1.UserStatus.UNVERIFIED,
              securityPreference: {
                create: {
                  biometricEnabled: false,
                  pinEnabled: false,
                  appLockTimeoutSeconds: 60,
                  requireReauthForSensitiveAction: true
                }
              }
            },
            include: {
              identities: true,
              securityPreference: true
            }
          });
          await tx.emailVerificationChallenge.create({
            data: {
              purpose: client_1.EmailChallengePurpose.SIGNUP_VERIFICATION,
              userId: user.id,
              email: cleanEmail,
              otpHash,
              expiresAt,
              maxAttempts,
              resendAvailableAt
            }
          });
          return user;
        });
        await this.mailService.sendVerificationOtpEmail({
          to: cleanEmail,
          displayName,
          otp,
          expiresInMinutes: otpExpiryMinutes
        });
        await this.securityLogger.record({
          eventType: "REGISTER_SUCCESS",
          userId: createdUser.id,
          ipAddress: reqMeta.ipAddress,
          userAgent: reqMeta.userAgent,
          metadata: { email: cleanEmail }
        });
        return {
          message: "Registration successful. Please enter the 6-digit verification code sent to your email.",
          verificationRequired: true,
          email: cleanEmail,
          otpExpiresInSeconds: otpExpiryMinutes * 60,
          resendCooldownSeconds,
          user: this.sanitizeUser(createdUser)
        };
      }
      async reissueUnverifiedRegistration(existing, dto, reqMeta) {
        const cleanEmail = dto.email.trim();
        const displayName = dto.displayName.trim();
        const otpExpiryMinutes = this.configService.get("OTP_EXPIRY_MINUTES", {
          infer: true
        });
        const maxAttempts = this.configService.get("OTP_MAX_ATTEMPTS", {
          infer: true
        });
        const resendCooldownSeconds = this.configService.get("OTP_RESEND_COOLDOWN_SECONDS", { infer: true });
        const now = /* @__PURE__ */ new Date();
        const latestChallenge = await this.prisma.emailVerificationChallenge.findFirst({
          where: { userId: existing.id, consumedAt: null, purpose: client_1.EmailChallengePurpose.SIGNUP_VERIFICATION },
          orderBy: { createdAt: "desc" }
        });
        if (latestChallenge && latestChallenge.resendAvailableAt > now) {
          const retryAfterSeconds = Math.ceil((latestChallenge.resendAvailableAt.getTime() - now.getTime()) / 1e3);
          throw new common_1.HttpException({
            errorCode: "OTP_RESEND_COOLDOWN",
            message: `A verification code was sent recently. Enter it, or wait ${retryAfterSeconds} seconds to request a new one.`,
            details: { retryAfterSeconds, email: existing.email }
          }, common_1.HttpStatus.TOO_MANY_REQUESTS);
        }
        const passwordHash = await this.cryptoService.hashPassword(dto.password);
        const otp = this.cryptoService.generateSixDigitOtp();
        const otpHash = await this.cryptoService.hashSecret(otp);
        const expiresAt = new Date(now.getTime() + otpExpiryMinutes * 60 * 1e3);
        const resendAvailableAt = new Date(now.getTime() + resendCooldownSeconds * 1e3);
        const updatedUser = await this.prisma.$transaction(async (tx) => {
          await tx.emailVerificationChallenge.updateMany({
            where: { userId: existing.id, consumedAt: null, purpose: client_1.EmailChallengePurpose.SIGNUP_VERIFICATION },
            data: { consumedAt: now }
          });
          await tx.emailVerificationChallenge.create({
            data: {
              purpose: client_1.EmailChallengePurpose.SIGNUP_VERIFICATION,
              userId: existing.id,
              email: cleanEmail,
              otpHash,
              expiresAt,
              maxAttempts,
              resendAvailableAt
            }
          });
          return tx.user.update({
            where: { id: existing.id },
            data: { displayName, email: cleanEmail, passwordHash },
            include: { identities: true, securityPreference: true }
          });
        });
        await this.mailService.sendVerificationOtpEmail({
          to: cleanEmail,
          displayName,
          otp,
          expiresInMinutes: otpExpiryMinutes
        });
        await this.securityLogger.record({
          eventType: "REGISTER_UNVERIFIED_REISSUED",
          userId: existing.id,
          ipAddress: reqMeta.ipAddress,
          userAgent: reqMeta.userAgent
        });
        return {
          message: "Registration successful. Please enter the 6-digit verification code sent to your email.",
          verificationRequired: true,
          email: cleanEmail,
          otpExpiresInSeconds: otpExpiryMinutes * 60,
          resendCooldownSeconds,
          user: this.sanitizeUser(updatedUser)
        };
      }
      async sendEmailVerification(dto, reqMeta) {
        const normalizedEmail = this.cryptoService.normalizeEmail(dto.email);
        const otpExpiryMinutes = this.configService.get("OTP_EXPIRY_MINUTES", {
          infer: true
        });
        const maxAttempts = this.configService.get("OTP_MAX_ATTEMPTS", {
          infer: true
        });
        const resendCooldownSeconds = this.configService.get("OTP_RESEND_COOLDOWN_SECONDS", { infer: true });
        const user = await this.prisma.user.findUnique({
          where: { normalizedEmail }
        });
        if (!user || user.emailVerifiedAt !== null || user.deletedAt !== null) {
          return {
            message: "If an unverified account exists for this email, a verification code has been sent.",
            otpExpiresInSeconds: otpExpiryMinutes * 60,
            resendCooldownSeconds
          };
        }
        const now = /* @__PURE__ */ new Date();
        const latestChallenge = await this.prisma.emailVerificationChallenge.findFirst({
          where: {
            userId: user.id,
            purpose: client_1.EmailChallengePurpose.SIGNUP_VERIFICATION,
            consumedAt: null
          },
          orderBy: { createdAt: "desc" }
        });
        if (latestChallenge && latestChallenge.resendAvailableAt > now) {
          const retryAfterSeconds = Math.ceil((latestChallenge.resendAvailableAt.getTime() - now.getTime()) / 1e3);
          throw new common_1.HttpException({
            errorCode: "OTP_RESEND_COOLDOWN",
            message: `Please wait ${retryAfterSeconds} seconds before requesting another verification code.`,
            details: { retryAfterSeconds }
          }, common_1.HttpStatus.TOO_MANY_REQUESTS);
        }
        const otp = this.cryptoService.generateSixDigitOtp();
        const otpHash = await this.cryptoService.hashSecret(otp);
        const expiresAt = new Date(now.getTime() + otpExpiryMinutes * 60 * 1e3);
        const resendAvailableAt = new Date(now.getTime() + resendCooldownSeconds * 1e3);
        await this.prisma.$transaction(async (tx) => {
          await tx.emailVerificationChallenge.updateMany({
            where: { userId: user.id, consumedAt: null, purpose: client_1.EmailChallengePurpose.SIGNUP_VERIFICATION },
            data: { consumedAt: now }
          });
          await tx.emailVerificationChallenge.create({
            data: {
              purpose: client_1.EmailChallengePurpose.SIGNUP_VERIFICATION,
              userId: user.id,
              email: user.email,
              otpHash,
              expiresAt,
              maxAttempts,
              resendAvailableAt
            }
          });
        });
        await this.mailService.sendVerificationOtpEmail({
          to: user.email,
          displayName: user.displayName,
          otp,
          expiresInMinutes: otpExpiryMinutes
        });
        await this.securityLogger.record({
          eventType: "EMAIL_OTP_SENT",
          userId: user.id,
          ipAddress: reqMeta.ipAddress,
          userAgent: reqMeta.userAgent
        });
        return {
          message: "If an unverified account exists for this email, a verification code has been sent.",
          otpExpiresInSeconds: otpExpiryMinutes * 60,
          resendCooldownSeconds
        };
      }
      async confirmEmailVerification(dto, reqMeta) {
        const normalizedEmail = this.cryptoService.normalizeEmail(dto.email);
        const user = await this.prisma.user.findUnique({
          where: { normalizedEmail },
          include: {
            identities: true,
            securityPreference: true
          }
        });
        if (!user || user.deletedAt !== null) {
          throw new common_1.BadRequestException({
            errorCode: "INVALID_OTP",
            message: "Invalid or expired verification code."
          });
        }
        if (user.status === client_1.UserStatus.UNVERIFIED) {
          this.enforcePasswordPolicy(dto.password);
        }
        const latestChallenge = await this.prisma.emailVerificationChallenge.findFirst({
          where: { userId: user.id, purpose: client_1.EmailChallengePurpose.SIGNUP_VERIFICATION },
          orderBy: { createdAt: "desc" }
        });
        if (!latestChallenge) {
          throw new common_1.BadRequestException({
            errorCode: "INVALID_OTP",
            message: "Invalid or expired verification code."
          });
        }
        if (latestChallenge.consumedAt !== null) {
          throw new common_1.BadRequestException({
            errorCode: "OTP_ALREADY_USED",
            message: "This verification code has already been used. Please request a new code if needed."
          });
        }
        const now = /* @__PURE__ */ new Date();
        if (latestChallenge.expiresAt <= now) {
          throw new common_1.BadRequestException({
            errorCode: "OTP_EXPIRED",
            message: "Verification code has expired. Please request a new 6-digit code."
          });
        }
        const attempt = await this.reserveOtpAttempt(latestChallenge.id);
        if (!attempt) {
          throw new common_1.HttpException({
            errorCode: "OTP_MAX_ATTEMPTS_EXCEEDED",
            message: "Maximum verification attempts exceeded. Please request a new code."
          }, common_1.HttpStatus.TOO_MANY_REQUESTS);
        }
        const isOtpValid = await this.cryptoService.verifySecret(latestChallenge.otpHash, dto.code);
        if (!isOtpValid) {
          const updated = attempt;
          await this.securityLogger.record({
            eventType: "EMAIL_OTP_FAILED",
            userId: user.id,
            ipAddress: reqMeta.ipAddress,
            userAgent: reqMeta.userAgent,
            metadata: {
              failedAttempts: updated.failedAttempts,
              maxAttempts: updated.maxAttempts
            }
          });
          if (updated.failedAttempts >= updated.maxAttempts) {
            throw new common_1.HttpException({
              errorCode: "OTP_MAX_ATTEMPTS_EXCEEDED",
              message: "Maximum verification attempts exceeded. Please request a new code."
            }, common_1.HttpStatus.TOO_MANY_REQUESTS);
          }
          throw new common_1.BadRequestException({
            errorCode: "INVALID_OTP",
            message: "Invalid verification code.",
            details: {
              remainingAttempts: Math.max(0, updated.maxAttempts - updated.failedAttempts)
            }
          });
        }
        const isFirstVerification = user.status === client_1.UserStatus.UNVERIFIED;
        let verifiedPasswordHash = null;
        if (isFirstVerification) {
          verifiedPasswordHash = await this.cryptoService.hashPassword(dto.password);
        } else {
          const passwordMatches = Boolean(user.passwordHash) && await this.cryptoService.verifyPassword(user.passwordHash, dto.password);
          if (!passwordMatches) {
            throw new common_1.UnauthorizedException({
              errorCode: "INVALID_CREDENTIALS",
              message: "Invalid email or password."
            });
          }
        }
        const verifiedUser = await this.prisma.$transaction(async (tx) => {
          const consumed = await tx.emailVerificationChallenge.updateMany({
            where: {
              id: latestChallenge.id,
              consumedAt: null
            },
            data: {
              consumedAt: now
            }
          });
          if (consumed.count !== 1) {
            throw new common_1.BadRequestException({
              errorCode: "OTP_ALREADY_USED",
              message: "This verification code has already been used."
            });
          }
          return tx.user.update({
            where: { id: user.id },
            data: {
              ...verifiedPasswordHash ? { passwordHash: verifiedPasswordHash } : {},
              emailVerifiedAt: user.emailVerifiedAt ?? now,
              status: user.status === client_1.UserStatus.UNVERIFIED ? client_1.UserStatus.ACTIVE : user.status
            },
            include: {
              identities: true,
              securityPreference: true
            }
          });
        });
        if (verifiedUser.status !== client_1.UserStatus.ACTIVE) {
          throw new common_1.ForbiddenException({
            errorCode: "ACCOUNT_SUSPENDED_OR_DISABLED",
            message: "Account is not eligible to sign in."
          });
        }
        await this.securityLogger.record({
          eventType: "EMAIL_VERIFIED",
          userId: verifiedUser.id,
          ipAddress: reqMeta.ipAddress,
          userAgent: reqMeta.userAgent
        });
        if (user.status === client_1.UserStatus.UNVERIFIED) {
          this.mailService.sendEmailVerificationConfirmedEmail({
            to: verifiedUser.email,
            email: verifiedUser.email,
            displayName: verifiedUser.displayName
          }).catch((err) => this.logger.warn(`Failed to deliver email verification confirmation: ${err.message}`));
          this.mailService.sendWelcomeEmail({
            to: verifiedUser.email,
            email: verifiedUser.email,
            displayName: verifiedUser.displayName
          }).catch((err) => this.logger.warn(`Failed to deliver welcome email: ${err.message}`));
        }
        return this.createAuthenticatedSession({
          user: verifiedUser,
          deviceName: dto.deviceName ?? "Artha Mobile Client",
          platform: dto.platform ?? "mobile",
          reqMeta,
          loginEventType: "LOGIN_AFTER_EMAIL_VERIFICATION"
        });
      }
      async login(dto, reqMeta) {
        const normalizedEmail = this.cryptoService.normalizeEmail(dto.email);
        await this.assertLoginNotThrottled(normalizedEmail, reqMeta);
        const user = await this.prisma.user.findUnique({
          where: { normalizedEmail },
          include: {
            identities: true,
            securityPreference: true
          }
        });
        if (!user || !user.passwordHash || user.deletedAt !== null) {
          await this.cryptoService.verifyPassword(DUMMY_ARGON2_HASH, dto.password);
          await this.recordLoginFailure(normalizedEmail);
          await this.securityLogger.record({
            eventType: "LOGIN_FAILURE",
            userId: user?.id ?? null,
            ipAddress: reqMeta.ipAddress,
            userAgent: reqMeta.userAgent,
            metadata: { reason: "USER_NOT_FOUND_OR_NO_PASSWORD" }
          });
          throw new common_1.UnauthorizedException({
            errorCode: "INVALID_CREDENTIALS",
            message: "Invalid email or password."
          });
        }
        const passwordValid = await this.cryptoService.verifyPassword(user.passwordHash, dto.password);
        if (!passwordValid) {
          await this.recordLoginFailure(normalizedEmail);
          await this.securityLogger.record({
            eventType: "LOGIN_FAILURE",
            userId: user.id,
            ipAddress: reqMeta.ipAddress,
            userAgent: reqMeta.userAgent,
            metadata: { reason: "INVALID_PASSWORD" }
          });
          throw new common_1.UnauthorizedException({
            errorCode: "INVALID_CREDENTIALS",
            message: "Invalid email or password."
          });
        }
        if (user.status === client_1.UserStatus.SUSPENDED || user.status === client_1.UserStatus.DISABLED) {
          await this.securityLogger.record({
            eventType: "LOGIN_FAILURE",
            userId: user.id,
            ipAddress: reqMeta.ipAddress,
            userAgent: reqMeta.userAgent,
            metadata: { reason: `ACCOUNT_${user.status}` }
          });
          throw new common_1.ForbiddenException({
            errorCode: "ACCOUNT_SUSPENDED_OR_DISABLED",
            message: "Your account has been suspended or disabled."
          });
        }
        if (user.emailVerifiedAt === null || user.status === client_1.UserStatus.UNVERIFIED) {
          await this.securityLogger.record({
            eventType: "LOGIN_FAILURE",
            userId: user.id,
            ipAddress: reqMeta.ipAddress,
            userAgent: reqMeta.userAgent,
            metadata: { reason: "EMAIL_NOT_VERIFIED" }
          });
          throw new common_1.ForbiddenException({
            errorCode: "EMAIL_NOT_VERIFIED",
            message: "Please verify your email address before signing in.",
            details: {
              email: user.email,
              verificationRequired: true
            }
          });
        }
        await this.cache.del(this.loginFailureKey(normalizedEmail));
        return this.createAuthenticatedSession({
          user,
          deviceName: dto.deviceName ?? "Artha Mobile Client",
          platform: dto.platform ?? "mobile",
          reqMeta,
          loginEventType: "LOGIN_SUCCESS",
          notifyNewSignIn: true
        });
      }
      loginFailureKey(normalizedEmail) {
        return `login-failures:${normalizedEmail}`;
      }
      async assertLoginNotThrottled(normalizedEmail, reqMeta) {
        const entry = await this.cache.get(this.loginFailureKey(normalizedEmail));
        if (!entry || entry.count < MAX_LOGIN_FAILURES_PER_ACCOUNT) {
          return;
        }
        const retryAfterSeconds = Math.max(1, Math.ceil((entry.windowEndsAt - Date.now()) / 1e3));
        await this.securityLogger.record({
          eventType: "LOGIN_ACCOUNT_THROTTLED",
          ipAddress: reqMeta.ipAddress,
          userAgent: reqMeta.userAgent,
          metadata: { failures: entry.count }
        });
        throw new common_1.HttpException({
          errorCode: "TOO_MANY_LOGIN_ATTEMPTS",
          message: `Too many failed sign-in attempts for this account. Try again in ${Math.ceil(retryAfterSeconds / 60)} minute(s), or reset your password.`,
          details: { retryAfterSeconds }
        }, common_1.HttpStatus.TOO_MANY_REQUESTS);
      }
      async recordLoginFailure(normalizedEmail) {
        const key = this.loginFailureKey(normalizedEmail);
        const now = Date.now();
        const existing = await this.cache.get(key);
        const entry = existing && existing.windowEndsAt > now ? { count: existing.count + 1, windowEndsAt: existing.windowEndsAt } : {
          count: 1,
          windowEndsAt: now + LOGIN_FAILURE_WINDOW_MINUTES * 60 * 1e3
        };
        await this.cache.set(key, entry, Math.max(1, Math.ceil((entry.windowEndsAt - now) / 1e3)));
      }
      async forgotPassword(dto, reqMeta) {
        const normalizedEmail = this.cryptoService.normalizeEmail(dto.email);
        const genericMessage = "If an account with that email exists, password reset instructions have been sent.";
        const user = await this.prisma.user.findUnique({
          where: { normalizedEmail }
        });
        if (!user || user.deletedAt !== null || user.status === client_1.UserStatus.DISABLED || user.status === client_1.UserStatus.SUSPENDED) {
          await this.securityLogger.record({
            eventType: "PASSWORD_RESET_REQUESTED_UNKNOWN_OR_INACTIVE",
            ipAddress: reqMeta.ipAddress,
            userAgent: reqMeta.userAgent
          });
          return { message: genericMessage };
        }
        const resetToken = this.cryptoService.generateSixDigitOtp();
        const tokenHash = await this.cryptoService.hashSecret(resetToken);
        const ttlMinutes = this.configService.get("PASSWORD_RESET_TTL_MINUTES", {
          infer: true
        });
        const now = /* @__PURE__ */ new Date();
        const expiresAt = new Date(now.getTime() + ttlMinutes * 60 * 1e3);
        await this.prisma.$transaction(async (tx) => {
          await tx.passwordResetChallenge.updateMany({
            where: { userId: user.id, consumedAt: null },
            data: { consumedAt: now }
          });
          await tx.passwordResetChallenge.create({
            data: {
              userId: user.id,
              tokenHash,
              expiresAt
            }
          });
        });
        await this.mailService.sendPasswordResetEmail({
          to: user.email,
          displayName: user.displayName,
          resetToken,
          expiresInMinutes: ttlMinutes
        });
        await this.securityLogger.record({
          eventType: "PASSWORD_RESET_REQUESTED",
          userId: user.id,
          ipAddress: reqMeta.ipAddress,
          userAgent: reqMeta.userAgent
        });
        return { message: genericMessage };
      }
      async resetPassword(dto, reqMeta) {
        this.enforcePasswordPolicy(dto.newPassword);
        const normalizedEmail = this.cryptoService.normalizeEmail(dto.email);
        const challenge = await this.prisma.passwordResetChallenge.findFirst({
          where: { user: { normalizedEmail, deletedAt: null } },
          orderBy: { createdAt: "desc" },
          include: { user: true }
        });
        if (!challenge) {
          throw new common_1.BadRequestException({
            errorCode: "INVALID_RESET_TOKEN",
            message: "Invalid or expired password reset code."
          });
        }
        if (challenge.consumedAt !== null) {
          throw new common_1.BadRequestException({
            errorCode: "RESET_TOKEN_ALREADY_USED",
            message: "This password reset code has already been used. Request a new one if needed."
          });
        }
        const now = /* @__PURE__ */ new Date();
        if (challenge.expiresAt <= now) {
          throw new common_1.BadRequestException({
            errorCode: "RESET_TOKEN_EXPIRED",
            message: "Password reset code has expired. Request a new one."
          });
        }
        const attemptRows = await this.prisma.$queryRaw`
      UPDATE "PasswordResetChallenge"
      SET "failedAttempts" = "failedAttempts" + 1
      WHERE "id" = ${challenge.id}::uuid
        AND "consumedAt" IS NULL
        AND "failedAttempts" < "maxAttempts"
      RETURNING "failedAttempts", "maxAttempts"
    `;
        const attempt = attemptRows[0];
        if (!attempt) {
          throw new common_1.HttpException({
            errorCode: "RESET_MAX_ATTEMPTS_EXCEEDED",
            message: "Too many incorrect reset codes. Request a new password reset code."
          }, common_1.HttpStatus.TOO_MANY_REQUESTS);
        }
        const codeValid = await this.cryptoService.verifySecret(challenge.tokenHash, dto.resetToken.trim());
        if (!codeValid) {
          await this.securityLogger.record({
            eventType: "PASSWORD_RESET_CODE_FAILED",
            userId: challenge.userId,
            ipAddress: reqMeta.ipAddress,
            userAgent: reqMeta.userAgent,
            metadata: { failedAttempts: attempt.failedAttempts }
          });
          const remainingAttempts = Math.max(0, attempt.maxAttempts - attempt.failedAttempts);
          if (remainingAttempts === 0) {
            throw new common_1.HttpException({
              errorCode: "RESET_MAX_ATTEMPTS_EXCEEDED",
              message: "Too many incorrect reset codes. Request a new password reset code."
            }, common_1.HttpStatus.TOO_MANY_REQUESTS);
          }
          throw new common_1.BadRequestException({
            errorCode: "INVALID_RESET_TOKEN",
            message: "Invalid password reset code.",
            details: { remainingAttempts }
          });
        }
        const newPasswordHash = await this.cryptoService.hashPassword(dto.newPassword);
        await this.prisma.$transaction(async (tx) => {
          const consumed = await tx.passwordResetChallenge.updateMany({
            where: { id: challenge.id, consumedAt: null },
            data: { consumedAt: now }
          });
          if (consumed.count !== 1) {
            throw new common_1.BadRequestException({
              errorCode: "RESET_TOKEN_ALREADY_USED",
              message: "This password reset token has already been used."
            });
          }
          await tx.user.update({
            where: { id: challenge.userId },
            data: {
              passwordHash: newPasswordHash
            }
          });
          await tx.authSession.updateMany({
            where: { userId: challenge.userId, revokedAt: null },
            data: {
              revokedAt: now,
              revokeReason: "PASSWORD_RESET"
            }
          });
          await tx.refreshToken.updateMany({
            where: {
              session: { userId: challenge.userId },
              revokedAt: null
            },
            data: { revokedAt: now }
          });
        });
        await this.mailService.sendPasswordResetCompletedEmail({
          to: challenge.user.email,
          displayName: challenge.user.displayName
        });
        await this.securityLogger.record({
          eventType: "PASSWORD_RESET_COMPLETED",
          userId: challenge.userId,
          ipAddress: reqMeta.ipAddress,
          userAgent: reqMeta.userAgent
        });
        return {
          message: "Your password has been reset and all active sessions have been signed out. You may now sign in with your new password."
        };
      }
      async changePassword(userId, sessionId, dto, reqMeta) {
        this.enforcePasswordPolicy(dto.newPassword);
        const session = await this.prisma.authSession.findUnique({
          where: { id: sessionId },
          include: { user: true }
        });
        if (!session || session.userId !== userId) {
          throw new common_1.UnauthorizedException({
            errorCode: "SESSION_REVOKED",
            message: "Invalid session."
          });
        }
        const user = session.user;
        const reauthWindowSeconds = this.configService.get("REAUTH_WINDOW_SECONDS", {
          infer: true
        });
        const now = /* @__PURE__ */ new Date();
        const isRecentlyReauthenticated = session.lastReauthenticatedAt !== null && now.getTime() - session.lastReauthenticatedAt.getTime() <= reauthWindowSeconds * 1e3;
        if (user.passwordHash) {
          if (dto.currentPassword) {
            const validCurrent = await this.cryptoService.verifyPassword(user.passwordHash, dto.currentPassword);
            if (!validCurrent) {
              await this.securityLogger.record({
                eventType: "PASSWORD_CHANGE_FAILED",
                userId,
                sessionId,
                ipAddress: reqMeta.ipAddress,
                userAgent: reqMeta.userAgent
              });
              throw new common_1.UnauthorizedException({
                errorCode: "INVALID_CURRENT_PASSWORD",
                message: "Current password is incorrect."
              });
            }
          } else if (!isRecentlyReauthenticated) {
            throw new common_1.UnauthorizedException({
              errorCode: "REAUTHENTICATION_REQUIRED",
              message: "Please provide your current password or re-authenticate to change your password."
            });
          }
          const isSamePassword = await this.cryptoService.verifyPassword(user.passwordHash, dto.newPassword);
          if (isSamePassword) {
            throw new common_1.BadRequestException({
              errorCode: "PASSWORD_UNCHANGED",
              message: "New password must be different from your current password."
            });
          }
        } else if (!isRecentlyReauthenticated) {
          throw new common_1.UnauthorizedException({
            errorCode: "REAUTHENTICATION_REQUIRED",
            message: "Recent re-authentication is required to set a password."
          });
        }
        const newPasswordHash = await this.cryptoService.hashPassword(dto.newPassword);
        const revokeOthers = dto.revokeOtherSessions !== false;
        await this.prisma.$transaction(async (tx) => {
          await tx.user.update({
            where: { id: userId },
            data: { passwordHash: newPasswordHash }
          });
          await tx.authSession.update({
            where: { id: sessionId },
            data: { lastReauthenticatedAt: now }
          });
          if (revokeOthers) {
            await tx.authSession.updateMany({
              where: {
                userId,
                id: { not: sessionId },
                revokedAt: null
              },
              data: {
                revokedAt: now,
                revokeReason: "PASSWORD_CHANGED"
              }
            });
            await tx.refreshToken.updateMany({
              where: {
                session: {
                  userId,
                  id: { not: sessionId }
                },
                revokedAt: null
              },
              data: { revokedAt: now }
            });
          }
        });
        await this.securityLogger.record({
          eventType: "PASSWORD_CHANGED",
          userId,
          sessionId,
          ipAddress: reqMeta.ipAddress,
          userAgent: reqMeta.userAgent,
          metadata: { revokedOtherSessions: revokeOthers }
        });
        this.mailService.sendPasswordResetCompletedEmail({
          to: user.email,
          displayName: user.displayName,
          changedAt: now
        }).catch((err) => this.logger.warn(`Failed to deliver password changed confirmation email: ${err.message}`));
        return {
          message: "Password updated successfully."
        };
      }
      async loginWithGoogle(dto, reqMeta) {
        const verified = await this.oauthVerifier.verifyGoogleIdToken(dto.idToken);
        return this.handleOAuthSignIn({
          verified,
          deviceName: dto.deviceName ?? "Artha Mobile Client",
          platform: dto.platform ?? "mobile",
          reqMeta
        });
      }
      async loginWithApple(dto, reqMeta) {
        const verified = await this.oauthVerifier.verifyAppleIdentityToken({
          identityToken: dto.identityToken,
          fullName: dto.fullName
        });
        return this.handleOAuthSignIn({
          verified,
          deviceName: dto.deviceName ?? "Artha iOS Client",
          platform: dto.platform ?? "ios",
          reqMeta
        });
      }
      async handleOAuthSignIn(params) {
        const { verified, deviceName, platform, reqMeta } = params;
        const now = /* @__PURE__ */ new Date();
        const existingIdentity = await this.prisma.authIdentity.findUnique({
          where: {
            provider_providerSubject: {
              provider: verified.provider,
              providerSubject: verified.providerSubject
            }
          },
          include: {
            user: {
              include: {
                identities: true,
                securityPreference: true
              }
            }
          }
        });
        if (existingIdentity) {
          const user = existingIdentity.user;
          if (!user.isActive || user.deletedAt !== null || user.status === client_1.UserStatus.SUSPENDED || user.status === client_1.UserStatus.DISABLED) {
            throw new common_1.ForbiddenException({
              errorCode: "ACCOUNT_SUSPENDED_OR_DISABLED",
              message: "Your account has been suspended or disabled."
            });
          }
          const updatedUser = await this.prisma.$transaction(async (tx) => {
            await tx.authIdentity.update({
              where: { id: existingIdentity.id },
              data: {
                lastUsedAt: now,
                providerEmail: verified.email ?? existingIdentity.providerEmail
              }
            });
            const shouldActivate = user.status === client_1.UserStatus.UNVERIFIED && verified.emailVerified && verified.email === user.normalizedEmail;
            const shouldUpdateAvatar = !user.avatarUrl && Boolean(verified.avatarUrl);
            if (shouldActivate || shouldUpdateAvatar) {
              return tx.user.update({
                where: { id: user.id },
                data: {
                  ...shouldActivate ? {
                    status: client_1.UserStatus.ACTIVE,
                    emailVerifiedAt: user.emailVerifiedAt ?? now
                  } : {},
                  ...shouldUpdateAvatar ? { avatarUrl: verified.avatarUrl } : {}
                },
                include: {
                  identities: true,
                  securityPreference: true
                }
              });
            }
            return user;
          });
          return this.createAuthenticatedSession({
            user: updatedUser,
            deviceName,
            platform,
            reqMeta,
            loginEventType: `OAUTH_${verified.provider}_LOGIN_SUCCESS`,
            notifyNewSignIn: true
          });
        }
        if (!verified.email) {
          throw new common_1.BadRequestException({
            errorCode: "OAUTH_EMAIL_REQUIRED",
            message: "Unable to retrieve an email address from the identity provider. Please grant email permission or sign in with an already linked account."
          });
        }
        if (!verified.emailVerified) {
          throw new common_1.ForbiddenException({
            errorCode: "OAUTH_EMAIL_UNVERIFIED",
            message: "The email address on your social provider account is not verified."
          });
        }
        const normalizedEmail = this.cryptoService.normalizeEmail(verified.email);
        const existingUserByEmail = await this.prisma.user.findUnique({
          where: { normalizedEmail }
        });
        if (existingUserByEmail) {
          await this.securityLogger.record({
            eventType: "OAUTH_UNLINKED_EMAIL_COLLISION",
            userId: existingUserByEmail.id,
            ipAddress: reqMeta.ipAddress,
            userAgent: reqMeta.userAgent,
            metadata: {
              provider: verified.provider,
              normalizedEmail
            }
          });
          throw new common_1.ConflictException({
            errorCode: "ACCOUNT_LINKING_REQUIRED",
            message: "An Artha account with this email already exists. For your security, please sign in with your existing method and link this provider from Account Security."
          });
        }
        const derivedName = verified.displayName?.trim() || verified.email.split("@")[0].replace(/[._-]/g, " ") || "Artha Member";
        try {
          const newUser = await this.prisma.$transaction(async (tx) => {
            return tx.user.create({
              data: {
                displayName: derivedName,
                email: verified.email,
                normalizedEmail,
                avatarUrl: verified.avatarUrl ?? null,
                isActive: true,
                emailVerifiedAt: now,
                status: client_1.UserStatus.ACTIVE,
                identities: {
                  create: {
                    provider: verified.provider,
                    providerSubject: verified.providerSubject,
                    providerEmail: verified.email,
                    emailVerifiedByProvider: true
                  }
                },
                securityPreference: {
                  create: {
                    biometricEnabled: false,
                    pinEnabled: false,
                    appLockTimeoutSeconds: 60,
                    requireReauthForSensitiveAction: true
                  }
                }
              },
              include: {
                identities: true,
                securityPreference: true
              }
            });
          });
          this.mailService.sendWelcomeEmail({
            to: newUser.email,
            email: newUser.email,
            displayName: newUser.displayName
          }).catch((err) => this.logger.warn(`Failed to deliver OAuth welcome email: ${err.message}`));
          return this.createAuthenticatedSession({
            user: newUser,
            deviceName,
            platform,
            reqMeta,
            loginEventType: `OAUTH_${verified.provider}_REGISTER_AND_LOGIN`
          });
        } catch (err) {
          const prismaCode = err?.code;
          if (prismaCode === "P2002") {
            const racedIdentity = await this.prisma.authIdentity.findUnique({
              where: {
                provider_providerSubject: {
                  provider: verified.provider,
                  providerSubject: verified.providerSubject
                }
              },
              include: {
                user: {
                  include: {
                    identities: true,
                    securityPreference: true
                  }
                }
              }
            });
            if (racedIdentity) {
              return this.createAuthenticatedSession({
                user: racedIdentity.user,
                deviceName,
                platform,
                reqMeta,
                loginEventType: `OAUTH_${verified.provider}_LOGIN_SUCCESS`
              });
            }
            throw new common_1.ConflictException({
              errorCode: "ACCOUNT_LINKING_REQUIRED",
              message: "An Artha account with this email already exists. For your security, please sign in with your existing method and link this provider from Account Security."
            });
          }
          throw err;
        }
      }
      async linkGoogleIdentity(userId, dto, reqMeta) {
        const verified = await this.oauthVerifier.verifyGoogleIdToken(dto.idToken);
        return this.linkVerifiedIdentity(userId, verified, reqMeta);
      }
      async linkAppleIdentity(userId, dto, reqMeta) {
        const verified = await this.oauthVerifier.verifyAppleIdentityToken({
          identityToken: dto.identityToken,
          fullName: dto.fullName
        });
        return this.linkVerifiedIdentity(userId, verified, reqMeta);
      }
      async linkVerifiedIdentity(userId, verified, reqMeta) {
        const existingBySubject = await this.prisma.authIdentity.findUnique({
          where: {
            provider_providerSubject: {
              provider: verified.provider,
              providerSubject: verified.providerSubject
            }
          }
        });
        if (existingBySubject && existingBySubject.userId !== userId) {
          await this.securityLogger.record({
            eventType: "OAUTH_LINK_COLLISION",
            userId,
            ipAddress: reqMeta.ipAddress,
            userAgent: reqMeta.userAgent,
            metadata: { provider: verified.provider }
          });
          throw new common_1.ConflictException({
            errorCode: "OAUTH_IDENTITY_ALREADY_LINKED",
            message: "This social account is already linked to another Artha account."
          });
        }
        if (existingBySubject && existingBySubject.userId === userId) {
          return this.getMe(userId);
        }
        const existingSameProviderForUser = await this.prisma.authIdentity.findFirst({
          where: {
            userId,
            provider: verified.provider
          }
        });
        if (existingSameProviderForUser) {
          throw new common_1.ConflictException({
            errorCode: "PROVIDER_ALREADY_LINKED",
            message: `A ${verified.provider} account is already linked to your profile.`
          });
        }
        await this.prisma.authIdentity.create({
          data: {
            userId,
            provider: verified.provider,
            providerSubject: verified.providerSubject,
            providerEmail: verified.email,
            emailVerifiedByProvider: verified.emailVerified
          }
        });
        await this.securityLogger.record({
          eventType: "OAUTH_LINKED",
          userId,
          ipAddress: reqMeta.ipAddress,
          userAgent: reqMeta.userAgent,
          metadata: {
            provider: verified.provider,
            providerEmail: verified.email
          }
        });
        return this.getMe(userId);
      }
      async unlinkOAuthIdentity(userId, providerParam, reqMeta) {
        const normalizedProvider = providerParam.trim().toUpperCase();
        if (normalizedProvider !== client_1.AuthProvider.GOOGLE && normalizedProvider !== client_1.AuthProvider.APPLE) {
          throw new common_1.BadRequestException({
            errorCode: "UNSUPPORTED_OAUTH_PROVIDER",
            message: "Provider must be either google or apple."
          });
        }
        const provider = normalizedProvider;
        const user = await this.prisma.user.findUnique({
          where: { id: userId },
          include: { identities: true }
        });
        if (!user) {
          throw new common_1.NotFoundException({
            errorCode: "USER_NOT_FOUND",
            message: "User not found."
          });
        }
        const targetIdentity = user.identities.find((i) => i.provider === provider);
        if (!targetIdentity) {
          throw new common_1.NotFoundException({
            errorCode: "OAUTH_IDENTITY_NOT_LINKED",
            message: `No ${provider} account is linked to your profile.`
          });
        }
        const remainingIdentities = user.identities.filter((i) => i.provider !== provider);
        const hasPassword = Boolean(user.passwordHash);
        if (!hasPassword && remainingIdentities.length === 0) {
          throw new common_1.BadRequestException({
            errorCode: "CANNOT_UNLINK_LAST_AUTH_METHOD",
            message: "You cannot unlink your only sign-in method. Set an account password or link another provider first."
          });
        }
        await this.prisma.authIdentity.delete({
          where: { id: targetIdentity.id }
        });
        await this.securityLogger.record({
          eventType: "OAUTH_UNLINKED",
          userId,
          ipAddress: reqMeta.ipAddress,
          userAgent: reqMeta.userAgent,
          metadata: { provider }
        });
        return this.getMe(userId);
      }
      async refreshTokens(rawRefreshToken, reqMeta) {
        const tokenHash = this.cryptoService.hashOpaqueToken(rawRefreshToken.trim());
        const now = /* @__PURE__ */ new Date();
        const existingToken = await this.prisma.refreshToken.findUnique({
          where: { tokenHash },
          include: {
            session: {
              include: {
                user: {
                  include: {
                    identities: true,
                    securityPreference: true
                  }
                }
              }
            }
          }
        });
        if (!existingToken) {
          await this.securityLogger.record({
            eventType: "REFRESH_TOKEN_INVALID",
            ipAddress: reqMeta.ipAddress,
            userAgent: reqMeta.userAgent
          });
          throw new common_1.UnauthorizedException({
            errorCode: "INVALID_REFRESH_TOKEN",
            message: "Invalid or expired session token."
          });
        }
        if (existingToken.consumedAt !== null) {
          const graceTarget = await this.findGraceRetryReplacement(existingToken, now);
          if (graceTarget) {
            return this.rotateRefreshToken(graceTarget, reqMeta, now, "REFRESH_TOKEN_GRACE_RETRY");
          }
          await this.prisma.$transaction([
            this.prisma.refreshToken.updateMany({
              where: { familyId: existingToken.familyId, revokedAt: null },
              data: { revokedAt: now }
            }),
            this.prisma.authSession.update({
              where: { id: existingToken.sessionId },
              data: {
                revokedAt: now,
                revokeReason: "REFRESH_TOKEN_REUSE_DETECTED"
              }
            })
          ]);
          await this.securityLogger.record({
            eventType: "REFRESH_TOKEN_REUSE_DETECTED",
            userId: existingToken.session.userId,
            sessionId: existingToken.sessionId,
            ipAddress: reqMeta.ipAddress,
            userAgent: reqMeta.userAgent,
            metadata: {
              familyId: existingToken.familyId,
              tokenId: existingToken.id
            }
          });
          throw new common_1.UnauthorizedException({
            errorCode: "REFRESH_TOKEN_REUSED",
            message: "Session security alert: token reuse detected. This session has been revoked."
          });
        }
        return this.rotateRefreshToken(existingToken, reqMeta, now, "REFRESH_TOKEN_ROTATED");
      }
      async findGraceRetryReplacement(consumedToken, now) {
        const graceSeconds = this.configService.get("REFRESH_TOKEN_REUSE_GRACE_SECONDS", { infer: true });
        if (!graceSeconds || !consumedToken.consumedAt || !consumedToken.replacedByTokenId || now.getTime() - consumedToken.consumedAt.getTime() > graceSeconds * 1e3) {
          return null;
        }
        const replacement = await this.prisma.refreshToken.findUnique({
          where: { id: consumedToken.replacedByTokenId },
          include: {
            session: {
              include: {
                user: { include: { identities: true, securityPreference: true } }
              }
            }
          }
        });
        if (!replacement || replacement.consumedAt !== null || replacement.revokedAt !== null) {
          return null;
        }
        return replacement;
      }
      async rotateRefreshToken(token, reqMeta, now, eventType) {
        const session = token.session;
        const user = session.user;
        if (token.revokedAt !== null || token.expiresAt <= now || session.revokedAt !== null || session.expiresAt <= now || user.deletedAt !== null || user.status !== client_1.UserStatus.ACTIVE) {
          throw new common_1.UnauthorizedException({
            errorCode: "SESSION_EXPIRED_OR_REVOKED",
            message: "Invalid or expired session token."
          });
        }
        const refreshTtlDays = this.configService.get("REFRESH_TOKEN_TTL_DAYS", {
          infer: true
        });
        const candidateExpiry = new Date(now.getTime() + refreshTtlDays * 24 * 60 * 60 * 1e3);
        const nextRefreshExpiresAt = candidateExpiry < session.expiresAt ? candidateExpiry : session.expiresAt;
        const newRawRefreshToken = this.cryptoService.generateOpaqueToken(48);
        const newTokenHash = this.cryptoService.hashOpaqueToken(newRawRefreshToken);
        const rotated = await this.prisma.$transaction(async (tx) => {
          const consumedResult = await tx.refreshToken.updateMany({
            where: {
              id: token.id,
              consumedAt: null,
              revokedAt: null
            },
            data: {
              consumedAt: now
            }
          });
          if (consumedResult.count !== 1) {
            return false;
          }
          const replacement = await tx.refreshToken.create({
            data: {
              sessionId: session.id,
              tokenHash: newTokenHash,
              familyId: token.familyId,
              expiresAt: nextRefreshExpiresAt
            }
          });
          await tx.refreshToken.update({
            where: { id: token.id },
            data: { replacedByTokenId: replacement.id }
          });
          await tx.authSession.update({
            where: { id: session.id },
            data: {
              lastUsedAt: now,
              refreshTokenHash: newTokenHash,
              ipAddress: reqMeta.ipAddress ? reqMeta.ipAddress.slice(0, 64) : session.ipAddress
            }
          });
          return true;
        });
        if (!rotated) {
          await this.securityLogger.record({
            eventType: "REFRESH_TOKEN_ROTATION_CONFLICT",
            userId: user.id,
            sessionId: session.id,
            ipAddress: reqMeta.ipAddress,
            userAgent: reqMeta.userAgent,
            metadata: { familyId: token.familyId, tokenId: token.id }
          });
          throw new common_1.ConflictException({
            errorCode: "REFRESH_TOKEN_ROTATION_CONFLICT",
            message: "This session was refreshed by a concurrent request. Retry with the latest token."
          });
        }
        const accessTtlSeconds = this.configService.get("JWT_ACCESS_TTL_SECONDS", {
          infer: true
        });
        const accessToken = await this.signAccessToken(user.id, session.id);
        await this.securityLogger.record({
          eventType,
          userId: user.id,
          sessionId: session.id,
          ipAddress: reqMeta.ipAddress,
          userAgent: reqMeta.userAgent
        });
        return {
          accessToken,
          refreshToken: newRawRefreshToken,
          tokenType: "Bearer",
          expiresIn: accessTtlSeconds,
          session: {
            id: session.id,
            deviceName: session.deviceName,
            platform: session.platform,
            expiresAt: session.expiresAt.toISOString()
          },
          user: this.sanitizeUser(user)
        };
      }
      async logout(userId, sessionId, refreshToken, reqMeta) {
        const now = /* @__PURE__ */ new Date();
        const tokenHash = refreshToken ? this.cryptoService.hashOpaqueToken(refreshToken.trim()) : null;
        await this.prisma.$transaction(async (tx) => {
          await tx.authSession.updateMany({
            where: { id: sessionId, userId, revokedAt: null },
            data: {
              revokedAt: now,
              revokeReason: "USER_LOGOUT"
            }
          });
          await tx.refreshToken.updateMany({
            where: { sessionId, revokedAt: null },
            data: { revokedAt: now }
          });
          if (tokenHash) {
            await tx.refreshToken.updateMany({
              where: {
                tokenHash,
                session: { userId },
                revokedAt: null
              },
              data: { revokedAt: now }
            });
          }
        });
        await this.securityLogger.record({
          eventType: "SESSION_LOGOUT",
          userId,
          sessionId,
          ipAddress: reqMeta.ipAddress,
          userAgent: reqMeta.userAgent
        });
        return { message: "Signed out successfully." };
      }
      async logoutAll(userId, currentSessionId, reqMeta) {
        const now = /* @__PURE__ */ new Date();
        const result = await this.prisma.$transaction(async (tx) => {
          const sessionsUpdated = await tx.authSession.updateMany({
            where: { userId, revokedAt: null },
            data: {
              revokedAt: now,
              revokeReason: "USER_LOGOUT_ALL"
            }
          });
          await tx.refreshToken.updateMany({
            where: {
              session: { userId },
              revokedAt: null
            },
            data: { revokedAt: now }
          });
          return sessionsUpdated.count;
        });
        await this.securityLogger.record({
          eventType: "LOGOUT_ALL_SESSIONS",
          userId,
          sessionId: currentSessionId,
          ipAddress: reqMeta.ipAddress,
          userAgent: reqMeta.userAgent,
          metadata: { revokedCount: result }
        });
        return {
          message: "All active sessions have been signed out.",
          revokedCount: result
        };
      }
      deriveOperatingSystem(platform, userAgent) {
        const ua = (userAgent || "").toLowerCase();
        const p = (platform || "").toLowerCase();
        if (p.includes("ios") || ua.includes("iphone") || ua.includes("ipad")) {
          const match = ua.match(/os (\d+[._]\d+)/);
          return match ? `iOS ${match[1].replace("_", ".")}` : "iOS";
        }
        if (p.includes("android") || ua.includes("android")) {
          const match = ua.match(/android (\d+(\.\d+)?)/);
          return match ? `Android ${match[1]}` : "Android";
        }
        if (p.includes("mac") || ua.includes("macintosh") || ua.includes("mac os")) {
          return "macOS";
        }
        if (p.includes("win") || ua.includes("windows")) {
          return "Windows";
        }
        if (p.includes("linux") || ua.includes("linux")) {
          return "Linux";
        }
        if (p) {
          return p.charAt(0).toUpperCase() + p.slice(1);
        }
        return "Unknown OS";
      }
      deriveDeviceType(platform, userAgent) {
        const ua = (userAgent || "").toLowerCase();
        const p = (platform || "").toLowerCase();
        if (ua.includes("ipad") || ua.includes("tablet"))
          return "tablet";
        if (p.includes("ios") || p.includes("android") || ua.includes("mobile") || ua.includes("iphone")) {
          return "mobile";
        }
        if (p.includes("mac") || p.includes("win") || p.includes("linux") || p.includes("desktop")) {
          return "desktop";
        }
        return "mobile";
      }
      deriveApproximateLocation(ipAddress) {
        if (!ipAddress)
          return "India";
        if (ipAddress === "127.0.0.1" || ipAddress === "::1" || ipAddress.startsWith("10.") || ipAddress.startsWith("192.168.") || ipAddress.startsWith("172.") || ipAddress === "localhost") {
          return "Mumbai, India";
        }
        return "India";
      }
      async listSessions(userId, currentSessionId) {
        const now = /* @__PURE__ */ new Date();
        const sessions = await this.prisma.authSession.findMany({
          where: {
            userId,
            revokedAt: null,
            expiresAt: { gt: now }
          },
          orderBy: { lastUsedAt: "desc" }
        });
        return sessions.map((s) => ({
          id: s.id,
          deviceName: s.deviceName,
          platform: s.platform,
          deviceType: this.deriveDeviceType(s.platform, s.userAgent),
          operatingSystem: this.deriveOperatingSystem(s.platform, s.userAgent),
          approximateLocation: this.deriveApproximateLocation(s.ipAddress),
          ipAddress: null,
          createdAt: s.createdAt.toISOString(),
          lastUsedAt: s.lastUsedAt.toISOString(),
          expiresAt: s.expiresAt.toISOString(),
          isCurrent: s.id === currentSessionId
        }));
      }
      async revokeSession(userId, currentSessionId, targetSessionId, reqMeta, isSuspicious = false) {
        const targetSession = await this.prisma.authSession.findFirst({
          where: {
            id: targetSessionId,
            userId
          }
        });
        if (!targetSession) {
          throw new common_1.NotFoundException({
            errorCode: "SESSION_NOT_FOUND",
            message: "Session not found."
          });
        }
        const now = /* @__PURE__ */ new Date();
        const reason = isSuspicious ? "UNKNOWN_DEVICE_REPORTED" : "USER_REVOKED_SPECIFIC_SESSION";
        await this.prisma.$transaction([
          this.prisma.authSession.update({
            where: { id: targetSessionId },
            data: {
              revokedAt: targetSession.revokedAt ?? now,
              revokeReason: reason
            }
          }),
          this.prisma.refreshToken.updateMany({
            where: { sessionId: targetSessionId, revokedAt: null },
            data: { revokedAt: now }
          })
        ]);
        await this.securityLogger.record({
          eventType: isSuspicious ? "UNKNOWN_DEVICE_REPORTED" : "SESSION_REVOKED",
          userId,
          sessionId: currentSessionId,
          ipAddress: reqMeta.ipAddress,
          userAgent: reqMeta.userAgent,
          metadata: { targetSessionId, isSuspicious }
        });
        return {
          message: isSuspicious ? "Unknown device reported and signed out successfully. For your security, we recommend changing your password." : "Session revoked successfully.",
          revokedSessionId: targetSessionId,
          isSuspicious
        };
      }
      async reportSuspiciousSession(userId, currentSessionId, targetSessionId, reqMeta) {
        const result = await this.revokeSession(userId, currentSessionId, targetSessionId, reqMeta, true);
        return {
          message: result.message,
          revokedSessionId: result.revokedSessionId,
          recommendedAction: "CHANGE_PASSWORD"
        };
      }
      async revokeOtherSessions(userId, currentSessionId, reqMeta) {
        const now = /* @__PURE__ */ new Date();
        const revokedCount = await this.prisma.$transaction(async (tx) => {
          const otherSessions = await tx.authSession.findMany({
            where: {
              userId,
              id: { not: currentSessionId },
              revokedAt: null
            },
            select: { id: true }
          });
          const otherIds = otherSessions.map((s) => s.id);
          if (otherIds.length === 0) {
            return 0;
          }
          await tx.authSession.updateMany({
            where: { id: { in: otherIds } },
            data: {
              revokedAt: now,
              revokeReason: "USER_REVOKED_OTHER_SESSIONS"
            }
          });
          await tx.refreshToken.updateMany({
            where: {
              sessionId: { in: otherIds },
              revokedAt: null
            },
            data: { revokedAt: now }
          });
          return otherIds.length;
        });
        await this.securityLogger.record({
          eventType: "LOGOUT_ALL_OTHER_DEVICES",
          userId,
          sessionId: currentSessionId,
          ipAddress: reqMeta.ipAddress,
          userAgent: reqMeta.userAgent,
          metadata: { revokedCount }
        });
        return {
          message: revokedCount === 0 ? "No other active sessions found." : `Revoked ${revokedCount} other active session${revokedCount === 1 ? "" : "s"}.`,
          revokedCount
        };
      }
      async getMe(userId) {
        const user = await this.prisma.user.findUnique({
          where: { id: userId },
          include: {
            identities: true,
            securityPreference: true
          }
        });
        if (!user || user.deletedAt !== null) {
          throw new common_1.NotFoundException({
            errorCode: "USER_NOT_FOUND",
            message: "User not found."
          });
        }
        return this.sanitizeUser(user);
      }
      async updateProfile(userId, sessionId, dto, reqMeta) {
        const updateData = {};
        if (dto.timezone !== void 0) {
          if (!(0, local_calendar_1.isValidTimeZone)(dto.timezone)) {
            throw new common_1.BadRequestException({
              errorCode: "INVALID_TIMEZONE",
              message: "timezone must be an IANA time zone such as Asia/Kolkata."
            });
          }
          updateData.timezone = dto.timezone;
        }
        if (dto.displayName) {
          const cleanName = dto.displayName.trim();
          if (cleanName.length < 2 || cleanName.length > 80) {
            throw new common_1.BadRequestException({
              errorCode: "INVALID_DISPLAY_NAME",
              message: "Full name must be between 2 and 80 characters."
            });
          }
          updateData.displayName = cleanName;
        }
        if (dto.phoneNumber !== void 0) {
          updateData.phoneNumber = dto.phoneNumber ? dto.phoneNumber.trim() : null;
        }
        const updated = await this.prisma.user.update({
          where: { id: userId },
          data: updateData,
          include: {
            identities: true,
            securityPreference: true
          }
        });
        await this.securityLogger.record({
          eventType: "PROFILE_UPDATED",
          userId,
          sessionId,
          ipAddress: reqMeta.ipAddress,
          userAgent: reqMeta.userAgent,
          metadata: {
            displayNameUpdated: Boolean(dto.displayName),
            timezoneUpdated: dto.timezone !== void 0
          }
        });
        return this.sanitizeUser(updated);
      }
      async requestEmailChange(userId, sessionId, dto, reqMeta) {
        const session = await this.prisma.authSession.findUnique({
          where: { id: sessionId },
          include: { user: true }
        });
        if (!session || session.userId !== userId) {
          throw new common_1.UnauthorizedException({
            errorCode: "SESSION_REVOKED",
            message: "Invalid session."
          });
        }
        const user = session.user;
        if (!user || user.deletedAt !== null) {
          throw new common_1.UnauthorizedException({
            errorCode: "UNAUTHORIZED",
            message: "Session is no longer valid."
          });
        }
        const reauthWindowSeconds = this.configService.get("REAUTH_WINDOW_SECONDS", {
          infer: true
        });
        const isRecentlyReauthenticated = session.lastReauthenticatedAt !== null && Date.now() - session.lastReauthenticatedAt.getTime() <= reauthWindowSeconds * 1e3;
        if (dto.currentPassword) {
          if (!user.passwordHash) {
            throw new common_1.UnauthorizedException({
              errorCode: "REAUTHENTICATION_REQUIRED",
              message: "Please re-authenticate to change your email address."
            });
          }
          const validCurrent = await this.cryptoService.verifyPassword(user.passwordHash, dto.currentPassword);
          if (!validCurrent) {
            await this.securityLogger.record({
              eventType: "EMAIL_CHANGE_REAUTH_FAILED",
              userId,
              sessionId,
              ipAddress: reqMeta.ipAddress,
              userAgent: reqMeta.userAgent
            });
            throw new common_1.UnauthorizedException({
              errorCode: "INVALID_CURRENT_PASSWORD",
              message: "Current password is incorrect."
            });
          }
        } else if (!isRecentlyReauthenticated) {
          throw new common_1.UnauthorizedException({
            errorCode: "REAUTHENTICATION_REQUIRED",
            message: "Please provide your current password or re-authenticate to change your email address."
          });
        }
        const cleanEmail = dto.newEmail.trim();
        const normalizedEmail = this.cryptoService.normalizeEmail(cleanEmail);
        if (normalizedEmail === user.normalizedEmail) {
          throw new common_1.BadRequestException({
            errorCode: "EMAIL_UNCHANGED",
            message: "This is already your current email address."
          });
        }
        const existing = await this.prisma.user.findUnique({
          where: { normalizedEmail }
        });
        if (existing && existing.id !== userId) {
          throw new common_1.ConflictException({
            errorCode: "EMAIL_ALREADY_REGISTERED",
            message: "An account with this email address already exists."
          });
        }
        const otpExpiryMinutes = this.configService.get("OTP_EXPIRY_MINUTES", {
          infer: true
        });
        const maxAttempts = this.configService.get("OTP_MAX_ATTEMPTS", {
          infer: true
        });
        const resendCooldownSeconds = this.configService.get("OTP_RESEND_COOLDOWN_SECONDS", { infer: true });
        const now = /* @__PURE__ */ new Date();
        const latestChallenge = await this.prisma.emailVerificationChallenge.findFirst({
          where: { userId, consumedAt: null, purpose: client_1.EmailChallengePurpose.EMAIL_CHANGE },
          orderBy: { createdAt: "desc" }
        });
        if (latestChallenge && latestChallenge.resendAvailableAt > now) {
          const retryAfterSeconds = Math.ceil((latestChallenge.resendAvailableAt.getTime() - now.getTime()) / 1e3);
          throw new common_1.HttpException({
            errorCode: "OTP_RESEND_COOLDOWN",
            message: `Please wait ${retryAfterSeconds} seconds before requesting another verification code.`,
            details: { retryAfterSeconds }
          }, common_1.HttpStatus.TOO_MANY_REQUESTS);
        }
        const otp = this.cryptoService.generateSixDigitOtp();
        const otpHash = await this.cryptoService.hashSecret(otp);
        const expiresAt = new Date(now.getTime() + otpExpiryMinutes * 60 * 1e3);
        const resendAvailableAt = new Date(now.getTime() + resendCooldownSeconds * 1e3);
        await this.prisma.$transaction(async (tx) => {
          await tx.emailVerificationChallenge.updateMany({
            where: { userId, consumedAt: null, purpose: client_1.EmailChallengePurpose.EMAIL_CHANGE },
            data: { consumedAt: now }
          });
          await tx.emailVerificationChallenge.create({
            data: {
              purpose: client_1.EmailChallengePurpose.EMAIL_CHANGE,
              userId,
              email: cleanEmail,
              otpHash,
              expiresAt,
              maxAttempts,
              resendAvailableAt
            }
          });
        });
        await this.mailService.sendVerificationOtpEmail({
          to: cleanEmail,
          displayName: user.displayName,
          otp,
          expiresInMinutes: otpExpiryMinutes
        });
        await this.securityLogger.record({
          eventType: "EMAIL_CHANGE_REQUESTED",
          userId,
          sessionId,
          ipAddress: reqMeta.ipAddress,
          userAgent: reqMeta.userAgent
        });
        return {
          message: `A verification code has been sent to ${cleanEmail}.`,
          otpExpiresInSeconds: otpExpiryMinutes * 60,
          resendCooldownSeconds
        };
      }
      async confirmEmailChange(userId, sessionId, dto, reqMeta) {
        const user = await this.prisma.user.findUnique({ where: { id: userId } });
        if (!user || user.deletedAt !== null) {
          throw new common_1.UnauthorizedException({
            errorCode: "UNAUTHORIZED",
            message: "Session is no longer valid."
          });
        }
        const latestChallenge = await this.prisma.emailVerificationChallenge.findFirst({
          where: { userId, purpose: client_1.EmailChallengePurpose.EMAIL_CHANGE },
          orderBy: { createdAt: "desc" }
        });
        if (!latestChallenge || latestChallenge.email === user.email) {
          throw new common_1.BadRequestException({
            errorCode: "NO_PENDING_EMAIL_CHANGE",
            message: "No pending email change request found. Please request a new one."
          });
        }
        if (latestChallenge.consumedAt !== null) {
          throw new common_1.BadRequestException({
            errorCode: "OTP_ALREADY_USED",
            message: "This verification code has already been used. Please request a new code if needed."
          });
        }
        const now = /* @__PURE__ */ new Date();
        if (latestChallenge.expiresAt <= now) {
          throw new common_1.BadRequestException({
            errorCode: "OTP_EXPIRED",
            message: "Verification code has expired. Please request a new 6-digit code."
          });
        }
        const attempt = await this.reserveOtpAttempt(latestChallenge.id);
        if (!attempt) {
          throw new common_1.HttpException({
            errorCode: "OTP_MAX_ATTEMPTS_EXCEEDED",
            message: "Maximum verification attempts exceeded. Please request a new code."
          }, common_1.HttpStatus.TOO_MANY_REQUESTS);
        }
        const isOtpValid = await this.cryptoService.verifySecret(latestChallenge.otpHash, dto.code);
        if (!isOtpValid) {
          const updated = attempt;
          await this.securityLogger.record({
            eventType: "EMAIL_CHANGE_OTP_FAILED",
            userId,
            sessionId,
            ipAddress: reqMeta.ipAddress,
            userAgent: reqMeta.userAgent,
            metadata: {
              failedAttempts: updated.failedAttempts,
              maxAttempts: updated.maxAttempts
            }
          });
          if (updated.failedAttempts >= updated.maxAttempts) {
            throw new common_1.HttpException({
              errorCode: "OTP_MAX_ATTEMPTS_EXCEEDED",
              message: "Maximum verification attempts exceeded. Please request a new code."
            }, common_1.HttpStatus.TOO_MANY_REQUESTS);
          }
          throw new common_1.BadRequestException({
            errorCode: "INVALID_OTP",
            message: "Invalid verification code.",
            details: {
              remainingAttempts: Math.max(0, updated.maxAttempts - updated.failedAttempts)
            }
          });
        }
        const newEmail = latestChallenge.email;
        const newNormalizedEmail = this.cryptoService.normalizeEmail(newEmail);
        const oldEmail = user.email;
        let updatedUser;
        try {
          updatedUser = await this.prisma.$transaction(async (tx) => {
            const consumed = await tx.emailVerificationChallenge.updateMany({
              where: { id: latestChallenge.id, consumedAt: null },
              data: { consumedAt: now }
            });
            if (consumed.count !== 1) {
              throw new common_1.BadRequestException({
                errorCode: "OTP_ALREADY_USED",
                message: "This verification code has already been used."
              });
            }
            return tx.user.update({
              where: { id: userId },
              data: {
                email: newEmail,
                normalizedEmail: newNormalizedEmail,
                emailVerifiedAt: now
              },
              include: {
                identities: true,
                securityPreference: true
              }
            });
          });
        } catch (err) {
          const prismaCode = err?.code;
          if (prismaCode === "P2002") {
            throw new common_1.ConflictException({
              errorCode: "EMAIL_ALREADY_REGISTERED",
              message: "An account with this email address already exists."
            });
          }
          throw err;
        }
        await this.securityLogger.record({
          eventType: "EMAIL_CHANGED",
          userId,
          sessionId,
          ipAddress: reqMeta.ipAddress,
          userAgent: reqMeta.userAgent
        });
        await this.revokeOtherSessions(userId, sessionId, reqMeta);
        this.mailService.sendEmailChangedEmail({
          to: oldEmail,
          displayName: updatedUser.displayName,
          oldEmail,
          newEmail,
          changedAt: now
        }).catch((err) => this.logger.warn(`Failed to deliver email-changed notice to old address: ${err.message}`));
        this.mailService.sendEmailChangedEmail({
          to: newEmail,
          displayName: updatedUser.displayName,
          oldEmail,
          newEmail,
          changedAt: now
        }).catch((err) => this.logger.warn(`Failed to deliver email-changed notice to new address: ${err.message}`));
        return {
          message: "Your email address has been updated.",
          user: this.sanitizeUser(updatedUser)
        };
      }
      async deleteAccount(userId, sessionId, dto, reqMeta) {
        const confirmation = (dto.confirmationText ?? "").trim().toUpperCase();
        if (!dto.password && confirmation !== "DELETE") {
          throw new common_1.BadRequestException({
            errorCode: "CONFIRMATION_REQUIRED",
            message: "Please provide your password or type DELETE to confirm permanent account deletion."
          });
        }
        const user = await this.prisma.user.findUnique({
          where: { id: userId },
          include: {
            securityPreference: true,
            identities: true
          }
        });
        if (!user || user.deletedAt !== null) {
          throw new common_1.NotFoundException({
            errorCode: "USER_NOT_FOUND",
            message: "User account not found."
          });
        }
        if (user.passwordHash) {
          if (!dto.password) {
            throw new common_1.UnauthorizedException({
              errorCode: "PASSWORD_REQUIRED_FOR_DELETE",
              message: "Please enter your current password to confirm account deletion."
            });
          }
          const validPassword = await this.cryptoService.verifyPassword(user.passwordHash, dto.password);
          if (!validPassword) {
            await this.securityLogger.record({
              eventType: "ACCOUNT_DELETE_REAUTH_FAILED",
              userId,
              sessionId,
              ipAddress: reqMeta.ipAddress,
              userAgent: reqMeta.userAgent
            });
            throw new common_1.UnauthorizedException({
              errorCode: "INVALID_CREDENTIALS",
              message: "Incorrect password. Account deletion was cancelled."
            });
          }
        } else if (user.securityPreference?.pinEnabled && user.securityPreference?.pinHash) {
          if (!dto.pin) {
            throw new common_1.UnauthorizedException({
              errorCode: "PIN_REQUIRED_FOR_DELETE",
              message: "Please enter your App PIN to confirm account deletion."
            });
          }
          await this.verifyPinInternal(userId, dto.pin, reqMeta);
        }
        const now = /* @__PURE__ */ new Date();
        const anonymizedEmail = `deleted+${user.id}@deleted.artha.local`;
        await this.prisma.$transaction(async (tx) => {
          const ownedGroups = await tx.expenseGroup.findMany({
            where: { createdById: userId },
            include: {
              members: {
                orderBy: { createdAt: "asc" }
              }
            }
          });
          for (const group of ownedGroups) {
            const otherMembers = group.members.filter((m) => m.userId !== userId);
            if (otherMembers.length > 0) {
              const successor = otherMembers.find((m) => m.role === client_1.GroupRole.ADMIN) ?? otherMembers[0];
              await tx.expenseGroup.update({
                where: { id: group.id },
                data: { createdById: successor.userId }
              });
              await tx.expenseGroupMember.update({
                where: { id: successor.id },
                data: { role: client_1.GroupRole.OWNER }
              });
            } else {
              await tx.expenseGroup.delete({ where: { id: group.id } });
            }
          }
          await tx.expenseGroupMember.deleteMany({ where: { userId } });
          await tx.transaction.deleteMany({ where: { userId } });
          await tx.account.deleteMany({ where: { userId } });
          await tx.category.deleteMany({ where: { userId } });
          await tx.authIdentity.deleteMany({ where: { userId } });
          await tx.userSecurityPreference.deleteMany({ where: { userId } });
          await tx.authSession.updateMany({
            where: { userId, revokedAt: null },
            data: { revokedAt: now, revokeReason: "ACCOUNT_DELETED" }
          });
          await tx.refreshToken.updateMany({
            where: { session: { userId }, revokedAt: null },
            data: { revokedAt: now }
          });
          await tx.user.update({
            where: { id: userId },
            data: {
              displayName: "Deleted Artha User",
              email: anonymizedEmail,
              normalizedEmail: anonymizedEmail,
              passwordHash: null,
              avatarUrl: null,
              isActive: false,
              status: client_1.UserStatus.DELETED,
              deletedAt: now
            }
          });
        });
        await this.securityLogger.record({
          eventType: "ACCOUNT_DELETED",
          userId,
          sessionId,
          ipAddress: reqMeta.ipAddress,
          userAgent: reqMeta.userAgent
        });
        this.mailService.sendAccountDeletedEmail({
          to: user.email,
          displayName: user.displayName,
          effectiveDate: now
        }).catch((err) => this.logger.warn(`Failed to deliver account deleted confirmation email: ${err.message}`));
        return {
          message: "Your Artha account has been permanently deleted.",
          deletedAt: now.toISOString()
        };
      }
      async getSecurityPreferences(userId) {
        const user = await this.prisma.user.findUnique({
          where: { id: userId },
          include: {
            identities: true,
            securityPreference: true
          }
        });
        if (!user) {
          throw new common_1.NotFoundException({
            errorCode: "USER_NOT_FOUND",
            message: "User not found."
          });
        }
        const pref = user.securityPreference;
        return {
          biometricEnabled: pref?.biometricEnabled ?? false,
          pinEnabled: pref?.pinEnabled ?? false,
          appLockTimeoutSeconds: pref?.appLockTimeoutSeconds ?? 60,
          requireReauthForSensitiveAction: pref?.requireReauthForSensitiveAction ?? true,
          hasPassword: Boolean(user.passwordHash),
          linkedIdentities: user.identities.map((id) => ({
            provider: id.provider,
            providerEmail: id.providerEmail,
            linkedAt: id.createdAt.toISOString(),
            lastUsedAt: id.lastUsedAt.toISOString()
          }))
        };
      }
      async updateSecurityPreferences(userId, sessionId, dto, reqMeta) {
        const existingPref = await this.prisma.userSecurityPreference.findUnique({
          where: { userId }
        });
        let nextPinHash = existingPref?.pinHash ?? null;
        let nextPinEnabled = dto.pinEnabled ?? existingPref?.pinEnabled ?? false;
        if (existingPref?.pinEnabled && existingPref.pinHash) {
          const isChangingOrDisablingPin = dto.pinEnabled === false || dto.pin !== void 0;
          if (isChangingOrDisablingPin) {
            if (!dto.currentPin) {
              throw new common_1.UnauthorizedException({
                errorCode: "CURRENT_PIN_REQUIRED",
                message: "Please provide your current PIN to change or disable PIN protection."
              });
            }
            await this.verifyPinInternal(userId, dto.currentPin, reqMeta);
          }
        }
        if (dto.pinEnabled === true) {
          if (!dto.pin && !existingPref?.pinHash) {
            throw new common_1.BadRequestException({
              errorCode: "PIN_REQUIRED",
              message: "A 4 to 6 digit numeric PIN is required when enabling PIN lock."
            });
          }
          if (dto.pin) {
            nextPinHash = await this.cryptoService.hashSecret(dto.pin);
          }
        } else if (dto.pinEnabled === false) {
          nextPinHash = null;
          nextPinEnabled = false;
        } else if (dto.pin) {
          nextPinHash = await this.cryptoService.hashSecret(dto.pin);
          nextPinEnabled = true;
        }
        const pinCredentialChanged = nextPinHash !== (existingPref?.pinHash ?? null) || nextPinEnabled !== (existingPref?.pinEnabled ?? false);
        await this.prisma.userSecurityPreference.upsert({
          where: { userId },
          create: {
            userId,
            biometricEnabled: dto.biometricEnabled ?? false,
            biometricKeyId: dto.biometricKeyId ?? null,
            pinEnabled: nextPinEnabled,
            pinHash: nextPinHash,
            appLockTimeoutSeconds: dto.appLockTimeoutSeconds ?? 60,
            requireReauthForSensitiveAction: dto.requireReauthForSensitiveAction ?? true
          },
          update: {
            ...dto.biometricEnabled !== void 0 ? { biometricEnabled: dto.biometricEnabled } : {},
            ...dto.biometricKeyId !== void 0 ? { biometricKeyId: dto.biometricKeyId } : {},
            pinEnabled: nextPinEnabled,
            pinHash: nextPinHash,
            ...pinCredentialChanged ? { pinFailedAttempts: 0, pinLockedUntil: null } : {},
            ...dto.appLockTimeoutSeconds !== void 0 ? { appLockTimeoutSeconds: dto.appLockTimeoutSeconds } : {},
            ...dto.requireReauthForSensitiveAction !== void 0 ? {
              requireReauthForSensitiveAction: dto.requireReauthForSensitiveAction
            } : {}
          }
        });
        await this.securityLogger.record({
          eventType: "SECURITY_PREFERENCES_UPDATED",
          userId,
          sessionId,
          ipAddress: reqMeta.ipAddress,
          userAgent: reqMeta.userAgent,
          metadata: {
            biometricEnabled: dto.biometricEnabled,
            pinEnabled: nextPinEnabled,
            appLockTimeoutSeconds: dto.appLockTimeoutSeconds
          }
        });
        return this.getSecurityPreferences(userId);
      }
      async reauthenticate(userId, sessionId, dto, reqMeta) {
        if (!dto.password && !dto.pin) {
          throw new common_1.BadRequestException({
            errorCode: "CREDENTIALS_REQUIRED",
            message: "Provide either your password or your app PIN to re-authenticate."
          });
        }
        const user = await this.prisma.user.findUnique({
          where: { id: userId },
          include: { securityPreference: true }
        });
        if (!user) {
          throw new common_1.NotFoundException({
            errorCode: "USER_NOT_FOUND",
            message: "User not found."
          });
        }
        if (dto.password) {
          if (!user.passwordHash) {
            throw new common_1.BadRequestException({
              errorCode: "NO_PASSWORD_SET",
              message: "This account does not have a password configured."
            });
          }
          const valid = await this.cryptoService.verifyPassword(user.passwordHash, dto.password);
          if (!valid) {
            await this.securityLogger.record({
              eventType: "REAUTH_FAILED",
              userId,
              sessionId,
              ipAddress: reqMeta.ipAddress,
              userAgent: reqMeta.userAgent,
              metadata: { method: "password" }
            });
            throw new common_1.UnauthorizedException({
              errorCode: "INVALID_CREDENTIALS",
              message: "Invalid password."
            });
          }
        } else if (dto.pin) {
          await this.verifyPinInternal(userId, dto.pin, reqMeta);
        }
        const now = /* @__PURE__ */ new Date();
        await this.prisma.authSession.update({
          where: { id: sessionId },
          data: { lastReauthenticatedAt: now }
        });
        const reauthWindowSeconds = this.configService.get("REAUTH_WINDOW_SECONDS", {
          infer: true
        });
        await this.securityLogger.record({
          eventType: "REAUTHENTICATED",
          userId,
          sessionId,
          ipAddress: reqMeta.ipAddress,
          userAgent: reqMeta.userAgent,
          metadata: { method: dto.password ? "password" : "pin" }
        });
        return {
          verified: true,
          reauthenticatedAt: now.toISOString(),
          expiresInSeconds: reauthWindowSeconds
        };
      }
      async verifyPinInternal(userId, pin, reqMeta) {
        const pref = await this.prisma.userSecurityPreference.findUnique({
          where: { userId }
        });
        if (!pref || !pref.pinEnabled || !pref.pinHash) {
          throw new common_1.BadRequestException({
            errorCode: "PIN_NOT_ENABLED",
            message: "App PIN is not configured for this account."
          });
        }
        const now = /* @__PURE__ */ new Date();
        if (pref.pinLockedUntil && pref.pinLockedUntil > now) {
          const retryAfterSeconds = Math.ceil((pref.pinLockedUntil.getTime() - now.getTime()) / 1e3);
          throw new common_1.HttpException({
            errorCode: "PIN_LOCKED_OUT",
            message: `Too many failed PIN attempts. Try again in ${retryAfterSeconds} seconds.`,
            details: { retryAfterSeconds }
          }, common_1.HttpStatus.TOO_MANY_REQUESTS);
        }
        if (pref.pinLockedUntil && pref.pinLockedUntil <= now) {
          await this.prisma.userSecurityPreference.updateMany({
            where: { userId, pinLockedUntil: pref.pinLockedUntil },
            data: { pinFailedAttempts: 0, pinLockedUntil: null }
          });
        }
        const reserved = await this.prisma.userSecurityPreference.updateMany({
          where: {
            userId,
            pinFailedAttempts: { lt: MAX_PIN_ATTEMPTS },
            OR: [{ pinLockedUntil: null }, { pinLockedUntil: { lte: now } }]
          },
          data: { pinFailedAttempts: { increment: 1 } }
        });
        if (reserved.count !== 1) {
          throw new common_1.HttpException({
            errorCode: "PIN_LOCKED_OUT",
            message: `Too many failed PIN attempts. Try again in ${PIN_LOCKOUT_MINUTES} minutes.`,
            details: { retryAfterSeconds: PIN_LOCKOUT_MINUTES * 60 }
          }, common_1.HttpStatus.TOO_MANY_REQUESTS);
        }
        const valid = await this.cryptoService.verifySecret(pref.pinHash, pin);
        if (!valid) {
          const current = await this.prisma.userSecurityPreference.findUnique({
            where: { userId },
            select: { pinFailedAttempts: true }
          });
          const nextAttempts = current?.pinFailedAttempts ?? MAX_PIN_ATTEMPTS;
          const lockedUntil = nextAttempts >= MAX_PIN_ATTEMPTS ? new Date(now.getTime() + PIN_LOCKOUT_MINUTES * 60 * 1e3) : null;
          if (lockedUntil) {
            await this.prisma.userSecurityPreference.updateMany({
              where: { userId, pinLockedUntil: null },
              data: { pinLockedUntil: lockedUntil }
            });
          }
          await this.securityLogger.record({
            eventType: lockedUntil ? "PIN_LOCKOUT" : "PIN_VERIFY_FAILED",
            userId,
            ipAddress: reqMeta.ipAddress,
            userAgent: reqMeta.userAgent,
            metadata: { failedAttempts: nextAttempts }
          });
          if (lockedUntil) {
            throw new common_1.HttpException({
              errorCode: "PIN_LOCKED_OUT",
              message: `Maximum PIN attempts exceeded. PIN unlock is locked for ${PIN_LOCKOUT_MINUTES} minutes.`,
              details: { retryAfterSeconds: PIN_LOCKOUT_MINUTES * 60 }
            }, common_1.HttpStatus.TOO_MANY_REQUESTS);
          }
          throw new common_1.UnauthorizedException({
            errorCode: "INVALID_PIN",
            message: "Incorrect PIN.",
            details: {
              remainingAttempts: Math.max(0, MAX_PIN_ATTEMPTS - nextAttempts)
            }
          });
        }
        await this.prisma.userSecurityPreference.update({
          where: { userId },
          data: {
            pinFailedAttempts: 0,
            pinLockedUntil: null
          }
        });
      }
      async reserveOtpAttempt(challengeId) {
        const rows = await this.prisma.$queryRaw`
      UPDATE "EmailVerificationChallenge"
      SET "failedAttempts" = "failedAttempts" + 1
      WHERE "id" = ${challengeId}::uuid
        AND "consumedAt" IS NULL
        AND "failedAttempts" < "maxAttempts"
      RETURNING "failedAttempts", "maxAttempts"
    `;
        return rows[0] ?? null;
      }
      async createAuthenticatedSession(params) {
        const { user, deviceName, platform, reqMeta, loginEventType, notifyNewSignIn } = params;
        const now = /* @__PURE__ */ new Date();
        const sessionAbsoluteTtlDays = this.configService.get("SESSION_ABSOLUTE_TTL_DAYS", { infer: true });
        const refreshTtlDays = this.configService.get("REFRESH_TOKEN_TTL_DAYS", {
          infer: true
        });
        const accessTtlSeconds = this.configService.get("JWT_ACCESS_TTL_SECONDS", {
          infer: true
        });
        const sessionExpiresAt = new Date(now.getTime() + sessionAbsoluteTtlDays * 24 * 60 * 60 * 1e3);
        const refreshExpiresAt = new Date(now.getTime() + refreshTtlDays * 24 * 60 * 60 * 1e3);
        const rawRefreshToken = this.cryptoService.generateOpaqueToken(48);
        const refreshTokenHash = this.cryptoService.hashOpaqueToken(rawRefreshToken);
        const familyId = (0, node_crypto_1.randomUUID)();
        const session = await this.prisma.$transaction(async (tx) => {
          const createdSession = await tx.authSession.create({
            data: {
              userId: user.id,
              deviceName: deviceName.trim().slice(0, 120) || "Artha Mobile Client",
              platform: platform.trim().slice(0, 32) || "mobile",
              refreshTokenHash,
              ipAddress: reqMeta.ipAddress ? reqMeta.ipAddress.slice(0, 64) : null,
              userAgent: reqMeta.userAgent ? reqMeta.userAgent.slice(0, 256) : null,
              lastReauthenticatedAt: now,
              expiresAt: sessionExpiresAt
            }
          });
          await tx.refreshToken.create({
            data: {
              sessionId: createdSession.id,
              tokenHash: refreshTokenHash,
              familyId,
              expiresAt: refreshExpiresAt
            }
          });
          return createdSession;
        });
        const accessToken = await this.signAccessToken(user.id, session.id);
        await this.securityLogger.record({
          eventType: loginEventType,
          userId: user.id,
          sessionId: session.id,
          ipAddress: reqMeta.ipAddress,
          userAgent: reqMeta.userAgent,
          metadata: {
            deviceName: session.deviceName,
            platform: session.platform
          }
        });
        if (notifyNewSignIn) {
          this.mailService.sendNewSignInEmail({
            to: user.email,
            displayName: user.displayName,
            deviceName: session.deviceName,
            platform: session.platform,
            ipAddress: reqMeta.ipAddress ?? void 0,
            signedInAt: now
          }).catch((err) => this.logger.warn(`Failed to deliver new-sign-in notice: ${err.message}`));
        }
        return {
          accessToken,
          refreshToken: rawRefreshToken,
          tokenType: "Bearer",
          expiresIn: accessTtlSeconds,
          session: {
            id: session.id,
            deviceName: session.deviceName,
            platform: session.platform,
            expiresAt: session.expiresAt.toISOString()
          },
          user: this.sanitizeUser(user)
        };
      }
      async signAccessToken(userId, sessionId) {
        const secret = this.configService.get("JWT_SIGNING_SECRET", {
          infer: true
        });
        const issuer = this.configService.get("JWT_ISSUER", { infer: true });
        const audience = this.configService.get("JWT_AUDIENCE", { infer: true });
        const expiresIn = this.configService.get("JWT_ACCESS_TTL_SECONDS", {
          infer: true
        });
        return this.jwtService.signAsync({
          sub: userId,
          sid: sessionId
        }, {
          algorithm: "HS256",
          secret,
          issuer,
          audience,
          expiresIn
        });
      }
      sanitizeUser(user) {
        return {
          id: user.id,
          displayName: user.displayName,
          email: user.email,
          phoneNumber: user.phoneNumber ?? null,
          avatarUrl: user.avatarUrl ?? null,
          timezone: user.timezone,
          emailVerified: user.emailVerifiedAt !== null,
          emailVerifiedAt: user.emailVerifiedAt ? user.emailVerifiedAt.toISOString() : null,
          status: user.status,
          hasPassword: Boolean(user.passwordHash),
          linkedProviders: (user.identities ?? []).map((i) => i.provider),
          securityPreferences: {
            biometricEnabled: user.securityPreference?.biometricEnabled ?? false,
            pinEnabled: user.securityPreference?.pinEnabled ?? false,
            appLockTimeoutSeconds: user.securityPreference?.appLockTimeoutSeconds ?? 60,
            requireReauthForSensitiveAction: user.securityPreference?.requireReauthForSensitiveAction ?? true
          },
          createdAt: user.createdAt.toISOString()
        };
      }
    };
    exports.AuthService = AuthService;
    exports.AuthService = AuthService = AuthService_1 = __decorate([
      (0, common_1.Injectable)(),
      __metadata("design:paramtypes", [
        prisma_service_1.PrismaService,
        config_1.ConfigService,
        jwt_1.JwtService,
        crypto_service_1.CryptoService,
        mail_service_1.MailService,
        oauth_verifier_service_1.OAuthVerifierService,
        security_logger_service_1.SecurityLoggerService,
        cache_service_1.CacheService
      ])
    ], AuthService);
  }
});

// dist/auth/decorators/current-user.decorator.js
var require_current_user_decorator = __commonJS({
  "dist/auth/decorators/current-user.decorator.js"(exports) {
    "use strict";
    Object.defineProperty(exports, "__esModule", { value: true });
    exports.CurrentUser = void 0;
    var common_1 = __require("@nestjs/common");
    exports.CurrentUser = (0, common_1.createParamDecorator)((data, ctx) => {
      const request = ctx.switchToHttp().getRequest();
      const user = request.user;
      return data ? user[data] : user;
    });
  }
});

// dist/auth/dto/auth.dto.js
var require_auth_dto = __commonJS({
  "dist/auth/dto/auth.dto.js"(exports) {
    "use strict";
    var __decorate = exports && exports.__decorate || function(decorators, target, key, desc) {
      var c = arguments.length, r = c < 3 ? target : desc === null ? desc = Object.getOwnPropertyDescriptor(target, key) : desc, d;
      if (typeof Reflect === "object" && typeof Reflect.decorate === "function") r = Reflect.decorate(decorators, target, key, desc);
      else for (var i = decorators.length - 1; i >= 0; i--) if (d = decorators[i]) r = (c < 3 ? d(r) : c > 3 ? d(target, key, r) : d(target, key)) || r;
      return c > 3 && r && Object.defineProperty(target, key, r), r;
    };
    var __metadata = exports && exports.__metadata || function(k, v) {
      if (typeof Reflect === "object" && typeof Reflect.metadata === "function") return Reflect.metadata(k, v);
    };
    Object.defineProperty(exports, "__esModule", { value: true });
    exports.DeleteAccountDto = exports.UpdateProfileDto = exports.UpdateSecurityPreferencesDto = exports.ReauthenticateDto = exports.LogoutDto = exports.RefreshTokenDto = exports.AppleOAuthDto = exports.GoogleOAuthDto = exports.ChangePasswordDto = exports.ResetPasswordDto = exports.ForgotPasswordDto = exports.LoginDto = exports.ConfirmEmailChangeDto = exports.RequestEmailChangeDto = exports.ConfirmEmailVerificationDto = exports.SendEmailVerificationDto = exports.RegisterDto = exports.DeviceContextDto = void 0;
    var swagger_1 = __require("@nestjs/swagger");
    var class_transformer_1 = __require("class-transformer");
    var class_validator_1 = __require("class-validator");
    var trimString = ({ value }) => typeof value === "string" ? value.trim() : value;
    var DeviceContextDto = class {
      deviceName;
      platform;
    };
    exports.DeviceContextDto = DeviceContextDto;
    __decorate([
      (0, swagger_1.ApiPropertyOptional)({ example: "iPhone 16 Pro" }),
      (0, class_validator_1.IsOptional)(),
      (0, class_validator_1.IsString)(),
      (0, class_validator_1.MaxLength)(120),
      __metadata("design:type", String)
    ], DeviceContextDto.prototype, "deviceName", void 0);
    __decorate([
      (0, swagger_1.ApiPropertyOptional)({ example: "ios" }),
      (0, class_validator_1.IsOptional)(),
      (0, class_validator_1.IsString)(),
      (0, class_validator_1.MaxLength)(32),
      __metadata("design:type", String)
    ], DeviceContextDto.prototype, "platform", void 0);
    var RegisterDto = class extends DeviceContextDto {
      displayName;
      email;
      password;
    };
    exports.RegisterDto = RegisterDto;
    __decorate([
      (0, swagger_1.ApiProperty)({ example: "Vansh Mehta" }),
      (0, class_transformer_1.Transform)(trimString),
      (0, class_validator_1.IsString)(),
      (0, class_validator_1.IsNotEmpty)(),
      (0, class_validator_1.MinLength)(2),
      (0, class_validator_1.MaxLength)(80),
      __metadata("design:type", String)
    ], RegisterDto.prototype, "displayName", void 0);
    __decorate([
      (0, swagger_1.ApiProperty)({ example: "vansh@artha.app" }),
      (0, class_transformer_1.Transform)(trimString),
      (0, class_validator_1.IsEmail)(),
      (0, class_validator_1.MaxLength)(254),
      __metadata("design:type", String)
    ], RegisterDto.prototype, "email", void 0);
    __decorate([
      (0, swagger_1.ApiProperty)({
        example: "StrongPass#2026",
        description: "Minimum 8 characters, including uppercase, lowercase, number, and symbol."
      }),
      (0, class_validator_1.IsString)(),
      (0, class_validator_1.MinLength)(8),
      (0, class_validator_1.MaxLength)(128),
      (0, class_validator_1.Matches)(/^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[^A-Za-z\d]).+$/, {
        message: "Password must include at least one uppercase letter, one lowercase letter, one number, and one special character."
      }),
      __metadata("design:type", String)
    ], RegisterDto.prototype, "password", void 0);
    var SendEmailVerificationDto = class {
      email;
    };
    exports.SendEmailVerificationDto = SendEmailVerificationDto;
    __decorate([
      (0, swagger_1.ApiProperty)({ example: "vansh@artha.app" }),
      (0, class_transformer_1.Transform)(trimString),
      (0, class_validator_1.IsEmail)(),
      (0, class_validator_1.MaxLength)(254),
      __metadata("design:type", String)
    ], SendEmailVerificationDto.prototype, "email", void 0);
    var ConfirmEmailVerificationDto = class extends DeviceContextDto {
      email;
      code;
      password;
    };
    exports.ConfirmEmailVerificationDto = ConfirmEmailVerificationDto;
    __decorate([
      (0, swagger_1.ApiProperty)({ example: "vansh@artha.app" }),
      (0, class_transformer_1.Transform)(trimString),
      (0, class_validator_1.IsEmail)(),
      (0, class_validator_1.MaxLength)(254),
      __metadata("design:type", String)
    ], ConfirmEmailVerificationDto.prototype, "email", void 0);
    __decorate([
      (0, swagger_1.ApiProperty)({ example: "482910", description: "6-digit numeric OTP code" }),
      (0, class_transformer_1.Transform)(trimString),
      (0, class_validator_1.IsString)(),
      (0, class_validator_1.Length)(6, 6),
      (0, class_validator_1.Matches)(/^\d{6}$/, { message: "OTP code must be exactly 6 digits." }),
      __metadata("design:type", String)
    ], ConfirmEmailVerificationDto.prototype, "code", void 0);
    __decorate([
      (0, swagger_1.ApiProperty)({
        example: "StrongPass#2026",
        description: "Account password. For an unverified account this becomes the password, so only the person who receives the code decides it (prevents account pre-hijacking)."
      }),
      (0, class_validator_1.IsString)(),
      (0, class_validator_1.IsNotEmpty)(),
      (0, class_validator_1.MaxLength)(128),
      __metadata("design:type", String)
    ], ConfirmEmailVerificationDto.prototype, "password", void 0);
    var RequestEmailChangeDto = class {
      newEmail;
      currentPassword;
    };
    exports.RequestEmailChangeDto = RequestEmailChangeDto;
    __decorate([
      (0, swagger_1.ApiProperty)({ example: "new-address@artha.app" }),
      (0, class_transformer_1.Transform)(trimString),
      (0, class_validator_1.IsEmail)(),
      (0, class_validator_1.MaxLength)(254),
      __metadata("design:type", String)
    ], RequestEmailChangeDto.prototype, "newEmail", void 0);
    __decorate([
      (0, swagger_1.ApiPropertyOptional)({
        description: "Current password (required unless session was recently re-authenticated)"
      }),
      (0, class_validator_1.IsOptional)(),
      (0, class_validator_1.IsString)(),
      (0, class_validator_1.MaxLength)(128),
      __metadata("design:type", String)
    ], RequestEmailChangeDto.prototype, "currentPassword", void 0);
    var ConfirmEmailChangeDto = class {
      code;
    };
    exports.ConfirmEmailChangeDto = ConfirmEmailChangeDto;
    __decorate([
      (0, swagger_1.ApiProperty)({ example: "482910", description: "6-digit numeric OTP code" }),
      (0, class_transformer_1.Transform)(trimString),
      (0, class_validator_1.IsString)(),
      (0, class_validator_1.Length)(6, 6),
      (0, class_validator_1.Matches)(/^\d{6}$/, { message: "OTP code must be exactly 6 digits." }),
      __metadata("design:type", String)
    ], ConfirmEmailChangeDto.prototype, "code", void 0);
    var LoginDto = class extends DeviceContextDto {
      email;
      password;
    };
    exports.LoginDto = LoginDto;
    __decorate([
      (0, swagger_1.ApiProperty)({ example: "vansh@artha.app" }),
      (0, class_transformer_1.Transform)(trimString),
      (0, class_validator_1.IsEmail)(),
      (0, class_validator_1.MaxLength)(254),
      __metadata("design:type", String)
    ], LoginDto.prototype, "email", void 0);
    __decorate([
      (0, swagger_1.ApiProperty)({ example: "StrongPass#2026" }),
      (0, class_validator_1.IsString)(),
      (0, class_validator_1.IsNotEmpty)(),
      (0, class_validator_1.MaxLength)(128),
      __metadata("design:type", String)
    ], LoginDto.prototype, "password", void 0);
    var ForgotPasswordDto = class {
      email;
    };
    exports.ForgotPasswordDto = ForgotPasswordDto;
    __decorate([
      (0, swagger_1.ApiProperty)({ example: "vansh@artha.app" }),
      (0, class_transformer_1.Transform)(trimString),
      (0, class_validator_1.IsEmail)(),
      (0, class_validator_1.MaxLength)(254),
      __metadata("design:type", String)
    ], ForgotPasswordDto.prototype, "email", void 0);
    var ResetPasswordDto = class {
      email;
      resetToken;
      newPassword;
    };
    exports.ResetPasswordDto = ResetPasswordDto;
    __decorate([
      (0, swagger_1.ApiProperty)({ example: "vansh@artha.app" }),
      (0, class_transformer_1.Transform)(trimString),
      (0, class_validator_1.IsEmail)(),
      (0, class_validator_1.MaxLength)(254),
      __metadata("design:type", String)
    ], ResetPasswordDto.prototype, "email", void 0);
    __decorate([
      (0, swagger_1.ApiProperty)({
        example: "482910",
        description: "6-digit password reset code from the reset email"
      }),
      (0, class_transformer_1.Transform)(trimString),
      (0, class_validator_1.IsString)(),
      (0, class_validator_1.Matches)(/^\d{6}$/, { message: "Reset code must be exactly 6 digits." }),
      __metadata("design:type", String)
    ], ResetPasswordDto.prototype, "resetToken", void 0);
    __decorate([
      (0, swagger_1.ApiProperty)({ example: "NewStrongPass#2026" }),
      (0, class_validator_1.IsString)(),
      (0, class_validator_1.MinLength)(8),
      (0, class_validator_1.MaxLength)(128),
      (0, class_validator_1.Matches)(/^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[^A-Za-z\d]).+$/, {
        message: "Password must include at least one uppercase letter, one lowercase letter, one number, and one special character."
      }),
      __metadata("design:type", String)
    ], ResetPasswordDto.prototype, "newPassword", void 0);
    var ChangePasswordDto = class {
      currentPassword;
      newPassword;
      revokeOtherSessions;
    };
    exports.ChangePasswordDto = ChangePasswordDto;
    __decorate([
      (0, swagger_1.ApiPropertyOptional)({
        description: "Current password (required unless session was recently re-authenticated)"
      }),
      (0, class_validator_1.IsOptional)(),
      (0, class_validator_1.IsString)(),
      (0, class_validator_1.MaxLength)(128),
      __metadata("design:type", String)
    ], ChangePasswordDto.prototype, "currentPassword", void 0);
    __decorate([
      (0, swagger_1.ApiProperty)({ example: "UpdatedStrongPass#2026" }),
      (0, class_validator_1.IsString)(),
      (0, class_validator_1.MinLength)(8),
      (0, class_validator_1.MaxLength)(128),
      (0, class_validator_1.Matches)(/^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[^A-Za-z\d]).+$/, {
        message: "Password must include at least one uppercase letter, one lowercase letter, one number, and one special character."
      }),
      __metadata("design:type", String)
    ], ChangePasswordDto.prototype, "newPassword", void 0);
    __decorate([
      (0, swagger_1.ApiPropertyOptional)({ default: true }),
      (0, class_validator_1.IsOptional)(),
      (0, class_validator_1.IsBoolean)(),
      __metadata("design:type", Boolean)
    ], ChangePasswordDto.prototype, "revokeOtherSessions", void 0);
    var GoogleOAuthDto = class extends DeviceContextDto {
      idToken;
    };
    exports.GoogleOAuthDto = GoogleOAuthDto;
    __decorate([
      (0, swagger_1.ApiProperty)({ description: "Signed Google ID Token (JWT) from Google SDK" }),
      (0, class_validator_1.IsString)(),
      (0, class_validator_1.IsNotEmpty)(),
      (0, class_validator_1.MaxLength)(4096),
      __metadata("design:type", String)
    ], GoogleOAuthDto.prototype, "idToken", void 0);
    var AppleOAuthDto = class extends DeviceContextDto {
      identityToken;
      fullName;
    };
    exports.AppleOAuthDto = AppleOAuthDto;
    __decorate([
      (0, swagger_1.ApiProperty)({
        description: "Signed Apple identityToken (JWT) from Sign in with Apple"
      }),
      (0, class_validator_1.IsString)(),
      (0, class_validator_1.IsNotEmpty)(),
      (0, class_validator_1.MaxLength)(4096),
      __metadata("design:type", String)
    ], AppleOAuthDto.prototype, "identityToken", void 0);
    __decorate([
      (0, swagger_1.ApiPropertyOptional)({
        description: "Optional user display name provided by Apple on first authorization"
      }),
      (0, class_validator_1.IsOptional)(),
      (0, class_validator_1.IsString)(),
      (0, class_validator_1.MaxLength)(80),
      __metadata("design:type", String)
    ], AppleOAuthDto.prototype, "fullName", void 0);
    var RefreshTokenDto = class {
      refreshToken;
    };
    exports.RefreshTokenDto = RefreshTokenDto;
    __decorate([
      (0, swagger_1.ApiProperty)({ description: "Opaque refresh token" }),
      (0, class_validator_1.IsString)(),
      (0, class_validator_1.IsNotEmpty)(),
      (0, class_validator_1.MinLength)(24),
      (0, class_validator_1.MaxLength)(512),
      __metadata("design:type", String)
    ], RefreshTokenDto.prototype, "refreshToken", void 0);
    var LogoutDto = class {
      refreshToken;
    };
    exports.LogoutDto = LogoutDto;
    __decorate([
      (0, swagger_1.ApiPropertyOptional)({
        description: "Optional opaque refresh token to revoke alongside session"
      }),
      (0, class_validator_1.IsOptional)(),
      (0, class_validator_1.IsString)(),
      (0, class_validator_1.MaxLength)(512),
      __metadata("design:type", String)
    ], LogoutDto.prototype, "refreshToken", void 0);
    var ReauthenticateDto = class {
      password;
      pin;
    };
    exports.ReauthenticateDto = ReauthenticateDto;
    __decorate([
      (0, swagger_1.ApiPropertyOptional)({ description: "Account password for re-authentication" }),
      (0, class_validator_1.IsOptional)(),
      (0, class_validator_1.IsString)(),
      (0, class_validator_1.MaxLength)(128),
      __metadata("design:type", String)
    ], ReauthenticateDto.prototype, "password", void 0);
    __decorate([
      (0, swagger_1.ApiPropertyOptional)({ description: "4 to 6 digit app PIN for re-authentication" }),
      (0, class_validator_1.IsOptional)(),
      (0, class_validator_1.IsString)(),
      (0, class_validator_1.Matches)(/^\d{4,6}$/, { message: "PIN must be 4 to 6 digits." }),
      __metadata("design:type", String)
    ], ReauthenticateDto.prototype, "pin", void 0);
    var UpdateSecurityPreferencesDto = class {
      biometricEnabled;
      biometricKeyId;
      pinEnabled;
      pin;
      currentPin;
      appLockTimeoutSeconds;
      requireReauthForSensitiveAction;
    };
    exports.UpdateSecurityPreferencesDto = UpdateSecurityPreferencesDto;
    __decorate([
      (0, swagger_1.ApiPropertyOptional)(),
      (0, class_validator_1.IsOptional)(),
      (0, class_validator_1.IsBoolean)(),
      __metadata("design:type", Boolean)
    ], UpdateSecurityPreferencesDto.prototype, "biometricEnabled", void 0);
    __decorate([
      (0, swagger_1.ApiPropertyOptional)(),
      (0, class_validator_1.IsOptional)(),
      (0, class_validator_1.IsString)(),
      (0, class_validator_1.MaxLength)(128),
      __metadata("design:type", Object)
    ], UpdateSecurityPreferencesDto.prototype, "biometricKeyId", void 0);
    __decorate([
      (0, swagger_1.ApiPropertyOptional)(),
      (0, class_validator_1.IsOptional)(),
      (0, class_validator_1.IsBoolean)(),
      __metadata("design:type", Boolean)
    ], UpdateSecurityPreferencesDto.prototype, "pinEnabled", void 0);
    __decorate([
      (0, swagger_1.ApiPropertyOptional)({
        description: "4 to 6 digit numeric PIN when enabling or changing PIN"
      }),
      (0, class_validator_1.IsOptional)(),
      (0, class_validator_1.IsString)(),
      (0, class_validator_1.Matches)(/^\d{4,6}$/, {
        message: "PIN must be 4 to 6 numeric digits."
      }),
      __metadata("design:type", String)
    ], UpdateSecurityPreferencesDto.prototype, "pin", void 0);
    __decorate([
      (0, swagger_1.ApiPropertyOptional)({
        description: "Current PIN when changing or disabling an existing PIN"
      }),
      (0, class_validator_1.IsOptional)(),
      (0, class_validator_1.IsString)(),
      (0, class_validator_1.Matches)(/^\d{4,6}$/, {
        message: "Current PIN must be 4 to 6 numeric digits."
      }),
      __metadata("design:type", String)
    ], UpdateSecurityPreferencesDto.prototype, "currentPin", void 0);
    __decorate([
      (0, swagger_1.ApiPropertyOptional)({ minimum: 0, maximum: 3600 }),
      (0, class_validator_1.IsOptional)(),
      (0, class_validator_1.IsInt)(),
      (0, class_validator_1.Min)(0),
      (0, class_validator_1.Max)(3600),
      __metadata("design:type", Number)
    ], UpdateSecurityPreferencesDto.prototype, "appLockTimeoutSeconds", void 0);
    __decorate([
      (0, swagger_1.ApiPropertyOptional)(),
      (0, class_validator_1.IsOptional)(),
      (0, class_validator_1.IsBoolean)(),
      __metadata("design:type", Boolean)
    ], UpdateSecurityPreferencesDto.prototype, "requireReauthForSensitiveAction", void 0);
    var UpdateProfileDto = class {
      displayName;
      phoneNumber;
      timezone;
    };
    exports.UpdateProfileDto = UpdateProfileDto;
    __decorate([
      (0, swagger_1.ApiPropertyOptional)({ example: "Vansh Mehta" }),
      (0, class_transformer_1.Transform)(trimString),
      (0, class_validator_1.IsString)(),
      (0, class_validator_1.IsOptional)(),
      (0, class_validator_1.MinLength)(2, { message: "Full name must be at least 2 characters." }),
      (0, class_validator_1.MaxLength)(80, { message: "Full name must be at most 80 characters." }),
      __metadata("design:type", String)
    ], UpdateProfileDto.prototype, "displayName", void 0);
    __decorate([
      (0, swagger_1.ApiPropertyOptional)({ example: "+91 98765 43210" }),
      (0, class_transformer_1.Transform)(trimString),
      (0, class_validator_1.IsString)(),
      (0, class_validator_1.IsOptional)(),
      __metadata("design:type", String)
    ], UpdateProfileDto.prototype, "phoneNumber", void 0);
    __decorate([
      (0, swagger_1.ApiPropertyOptional)({
        example: "Asia/Kolkata",
        description: 'IANA time zone that defines "today", "this month", etc. for your data.'
      }),
      (0, class_transformer_1.Transform)(trimString),
      (0, class_validator_1.IsOptional)(),
      (0, class_validator_1.IsString)(),
      (0, class_validator_1.MaxLength)(64),
      __metadata("design:type", String)
    ], UpdateProfileDto.prototype, "timezone", void 0);
    var DeleteAccountDto = class {
      confirmationText;
      password;
      pin;
    };
    exports.DeleteAccountDto = DeleteAccountDto;
    __decorate([
      (0, swagger_1.ApiPropertyOptional)({
        example: "DELETE",
        description: "Explicit confirmation phrase DELETE"
      }),
      (0, class_transformer_1.Transform)(trimString),
      (0, class_validator_1.IsString)(),
      (0, class_validator_1.IsOptional)(),
      __metadata("design:type", String)
    ], DeleteAccountDto.prototype, "confirmationText", void 0);
    __decorate([
      (0, swagger_1.ApiPropertyOptional)({
        description: "Current account password for re-authentication"
      }),
      (0, class_validator_1.IsOptional)(),
      (0, class_validator_1.IsString)(),
      (0, class_validator_1.MaxLength)(128),
      __metadata("design:type", String)
    ], DeleteAccountDto.prototype, "password", void 0);
    __decorate([
      (0, swagger_1.ApiPropertyOptional)({
        description: "4 to 6 digit app PIN for re-authentication"
      }),
      (0, class_validator_1.IsOptional)(),
      (0, class_validator_1.IsString)(),
      (0, class_validator_1.Matches)(/^\d{4,6}$/, { message: "PIN must be 4 to 6 numeric digits." }),
      __metadata("design:type", String)
    ], DeleteAccountDto.prototype, "pin", void 0);
  }
});

// dist/auth/guards/jwt-auth.guard.js
var require_jwt_auth_guard = __commonJS({
  "dist/auth/guards/jwt-auth.guard.js"(exports) {
    "use strict";
    var __decorate = exports && exports.__decorate || function(decorators, target, key, desc) {
      var c = arguments.length, r = c < 3 ? target : desc === null ? desc = Object.getOwnPropertyDescriptor(target, key) : desc, d;
      if (typeof Reflect === "object" && typeof Reflect.decorate === "function") r = Reflect.decorate(decorators, target, key, desc);
      else for (var i = decorators.length - 1; i >= 0; i--) if (d = decorators[i]) r = (c < 3 ? d(r) : c > 3 ? d(target, key, r) : d(target, key)) || r;
      return c > 3 && r && Object.defineProperty(target, key, r), r;
    };
    var __metadata = exports && exports.__metadata || function(k, v) {
      if (typeof Reflect === "object" && typeof Reflect.metadata === "function") return Reflect.metadata(k, v);
    };
    Object.defineProperty(exports, "__esModule", { value: true });
    exports.JwtAuthGuard = void 0;
    var common_1 = __require("@nestjs/common");
    var config_1 = __require("@nestjs/config");
    var jwt_1 = __require("@nestjs/jwt");
    var client_1 = __require("@prisma/client");
    var prisma_service_1 = require_prisma_service();
    var JwtAuthGuard = class JwtAuthGuard {
      jwtService;
      configService;
      prisma;
      constructor(jwtService, configService, prisma) {
        this.jwtService = jwtService;
        this.configService = configService;
        this.prisma = prisma;
      }
      async canActivate(context) {
        const request = context.switchToHttp().getRequest();
        const authHeader = request.headers.authorization;
        if (!authHeader || !authHeader.startsWith("Bearer ")) {
          throw new common_1.UnauthorizedException({
            errorCode: "MISSING_ACCESS_TOKEN",
            message: "Authentication token is required."
          });
        }
        const token = authHeader.slice("Bearer ".length).trim();
        if (!token) {
          throw new common_1.UnauthorizedException({
            errorCode: "MISSING_ACCESS_TOKEN",
            message: "Authentication token is required."
          });
        }
        let payload;
        try {
          payload = await this.jwtService.verifyAsync(token, {
            algorithms: ["HS256"],
            secret: this.configService.get("JWT_SIGNING_SECRET", { infer: true }),
            issuer: this.configService.get("JWT_ISSUER", { infer: true }),
            audience: this.configService.get("JWT_AUDIENCE", { infer: true })
          });
        } catch (err) {
          const isExpired = err instanceof Error && err.name === "TokenExpiredError";
          throw new common_1.UnauthorizedException({
            errorCode: isExpired ? "TOKEN_EXPIRED" : "INVALID_ACCESS_TOKEN",
            message: isExpired ? "Access token has expired." : "Invalid access token."
          });
        }
        if (!payload.sub || !payload.sid) {
          throw new common_1.UnauthorizedException({
            errorCode: "INVALID_ACCESS_TOKEN",
            message: "Malformed access token claims."
          });
        }
        const session = await this.prisma.authSession.findUnique({
          where: { id: payload.sid },
          include: { user: true }
        });
        const now = /* @__PURE__ */ new Date();
        if (!session || session.userId !== payload.sub || session.revokedAt !== null || session.expiresAt <= now) {
          throw new common_1.UnauthorizedException({
            errorCode: "SESSION_REVOKED",
            message: "Session is no longer active. Please sign in again."
          });
        }
        if (session.user.deletedAt !== null || session.user.status !== client_1.UserStatus.ACTIVE) {
          throw new common_1.UnauthorizedException({
            errorCode: "ACCOUNT_INACTIVE",
            message: "Account is not active."
          });
        }
        request.user = {
          userId: session.user.id,
          sessionId: session.id,
          email: session.user.email,
          displayName: session.user.displayName,
          timezone: session.user.timezone
        };
        return true;
      }
    };
    exports.JwtAuthGuard = JwtAuthGuard;
    exports.JwtAuthGuard = JwtAuthGuard = __decorate([
      (0, common_1.Injectable)(),
      __metadata("design:paramtypes", [
        jwt_1.JwtService,
        config_1.ConfigService,
        prisma_service_1.PrismaService
      ])
    ], JwtAuthGuard);
  }
});

// dist/auth/auth.controller.js
var require_auth_controller = __commonJS({
  "dist/auth/auth.controller.js"(exports) {
    "use strict";
    var __decorate = exports && exports.__decorate || function(decorators, target, key, desc) {
      var c = arguments.length, r = c < 3 ? target : desc === null ? desc = Object.getOwnPropertyDescriptor(target, key) : desc, d;
      if (typeof Reflect === "object" && typeof Reflect.decorate === "function") r = Reflect.decorate(decorators, target, key, desc);
      else for (var i = decorators.length - 1; i >= 0; i--) if (d = decorators[i]) r = (c < 3 ? d(r) : c > 3 ? d(target, key, r) : d(target, key)) || r;
      return c > 3 && r && Object.defineProperty(target, key, r), r;
    };
    var __metadata = exports && exports.__metadata || function(k, v) {
      if (typeof Reflect === "object" && typeof Reflect.metadata === "function") return Reflect.metadata(k, v);
    };
    var __param = exports && exports.__param || function(paramIndex, decorator) {
      return function(target, key) {
        decorator(target, key, paramIndex);
      };
    };
    Object.defineProperty(exports, "__esModule", { value: true });
    exports.AuthController = void 0;
    var common_1 = __require("@nestjs/common");
    var swagger_1 = __require("@nestjs/swagger");
    var throttler_1 = __require("@nestjs/throttler");
    var ip_throttler_guard_1 = require_ip_throttler_guard();
    var auth_service_1 = require_auth_service();
    var current_user_decorator_1 = require_current_user_decorator();
    var auth_dto_1 = require_auth_dto();
    var jwt_auth_guard_1 = require_jwt_auth_guard();
    var AuthController = class AuthController {
      authService;
      constructor(authService) {
        this.authService = authService;
      }
      extractMeta(req) {
        return (0, ip_throttler_guard_1.extractRequestMetadata)(req);
      }
      async register(dto, req) {
        return this.authService.register(dto, this.extractMeta(req));
      }
      async sendEmailVerification(dto, req) {
        return this.authService.sendEmailVerification(dto, this.extractMeta(req));
      }
      async confirmEmailVerification(dto, req) {
        return this.authService.confirmEmailVerification(dto, this.extractMeta(req));
      }
      async login(dto, req) {
        return this.authService.login(dto, this.extractMeta(req));
      }
      async forgotPassword(dto, req) {
        return this.authService.forgotPassword(dto, this.extractMeta(req));
      }
      async resetPassword(dto, req) {
        return this.authService.resetPassword(dto, this.extractMeta(req));
      }
      async changePassword(user, dto, req) {
        return this.authService.changePassword(user.userId, user.sessionId, dto, this.extractMeta(req));
      }
      async getMe(user) {
        return {
          user: await this.authService.getMe(user.userId),
          currentSessionId: user.sessionId
        };
      }
      async updateMe(user, dto, req) {
        const updatedUser = await this.authService.updateProfile(user.userId, user.sessionId, dto, this.extractMeta(req));
        return {
          message: "Profile updated successfully.",
          user: updatedUser
        };
      }
      async requestEmailChange(user, dto, req) {
        return this.authService.requestEmailChange(user.userId, user.sessionId, dto, this.extractMeta(req));
      }
      async confirmEmailChange(user, dto, req) {
        return this.authService.confirmEmailChange(user.userId, user.sessionId, dto, this.extractMeta(req));
      }
      async googleOAuth(dto, req) {
        return this.authService.loginWithGoogle(dto, this.extractMeta(req));
      }
      async appleOAuth(dto, req) {
        return this.authService.loginWithApple(dto, this.extractMeta(req));
      }
      async linkGoogle(user, dto, req) {
        const updated = await this.authService.linkGoogleIdentity(user.userId, dto, this.extractMeta(req));
        return {
          message: "Google account linked successfully.",
          user: updated
        };
      }
      async linkApple(user, dto, req) {
        const updated = await this.authService.linkAppleIdentity(user.userId, dto, this.extractMeta(req));
        return {
          message: "Apple account linked successfully.",
          user: updated
        };
      }
      async unlinkOAuth(user, provider, req) {
        const updated = await this.authService.unlinkOAuthIdentity(user.userId, provider, this.extractMeta(req));
        return {
          message: `${provider.toUpperCase()} account unlinked successfully.`,
          user: updated
        };
      }
      async refreshTokens(dto, req) {
        return this.authService.refreshTokens(dto.refreshToken, this.extractMeta(req));
      }
      async logout(user, dto, req) {
        return this.authService.logout(user.userId, user.sessionId, dto.refreshToken, this.extractMeta(req));
      }
      async logoutAll(user, req) {
        return this.authService.logoutAll(user.userId, user.sessionId, this.extractMeta(req));
      }
      async listSessions(user) {
        return {
          sessions: await this.authService.listSessions(user.userId, user.sessionId)
        };
      }
      async revokeSession(user, sessionId, req) {
        const isSuspicious = req.query?.isSuspicious === "true" || Boolean(req.body?.isSuspicious);
        return this.authService.revokeSession(user.userId, user.sessionId, sessionId, this.extractMeta(req), isSuspicious);
      }
      async reportSuspiciousSession(user, sessionId, req) {
        return this.authService.reportSuspiciousSession(user.userId, user.sessionId, sessionId, this.extractMeta(req));
      }
      async revokeOtherSessions(user, req) {
        return this.authService.revokeOtherSessions(user.userId, user.sessionId, this.extractMeta(req));
      }
      async logoutOtherSessions(user, req) {
        return this.authService.revokeOtherSessions(user.userId, user.sessionId, this.extractMeta(req));
      }
      async reauthenticate(user, dto, req) {
        return this.authService.reauthenticate(user.userId, user.sessionId, dto, this.extractMeta(req));
      }
      async deleteAccount(user, dto, req) {
        return this.authService.deleteAccount(user.userId, user.sessionId, dto, this.extractMeta(req));
      }
    };
    exports.AuthController = AuthController;
    __decorate([
      (0, common_1.Post)("register"),
      (0, throttler_1.Throttle)({ default: { limit: 8, ttl: 6e4 } }),
      (0, swagger_1.ApiOperation)({
        summary: "Register a new Artha account and dispatch a 6-digit email OTP"
      }),
      (0, swagger_1.ApiResponse)({ status: 201, description: "Account created in unverified state" }),
      (0, swagger_1.ApiResponse)({ status: 409, description: "Email already registered" }),
      __param(0, (0, common_1.Body)()),
      __param(1, (0, common_1.Req)()),
      __metadata("design:type", Function),
      __metadata("design:paramtypes", [auth_dto_1.RegisterDto, Object]),
      __metadata("design:returntype", Promise)
    ], AuthController.prototype, "register", null);
    __decorate([
      (0, common_1.Post)("email/verification/send"),
      (0, common_1.HttpCode)(common_1.HttpStatus.OK),
      (0, throttler_1.Throttle)({ default: { limit: 5, ttl: 6e4 } }),
      (0, swagger_1.ApiOperation)({
        summary: "Send or resend a 6-digit email verification code (OTP)"
      }),
      (0, swagger_1.ApiResponse)({ status: 200, description: "Verification code dispatched" }),
      (0, swagger_1.ApiResponse)({ status: 429, description: "Resend cooldown active" }),
      __param(0, (0, common_1.Body)()),
      __param(1, (0, common_1.Req)()),
      __metadata("design:type", Function),
      __metadata("design:paramtypes", [auth_dto_1.SendEmailVerificationDto, Object]),
      __metadata("design:returntype", Promise)
    ], AuthController.prototype, "sendEmailVerification", null);
    __decorate([
      (0, common_1.Post)("email/verification/confirm"),
      (0, common_1.HttpCode)(common_1.HttpStatus.OK),
      (0, throttler_1.Throttle)({ default: { limit: 10, ttl: 6e4 } }),
      (0, swagger_1.ApiOperation)({
        summary: "Confirm 6-digit email OTP and issue an authenticated Artha session"
      }),
      (0, swagger_1.ApiResponse)({ status: 200, description: "Email verified and session issued" }),
      (0, swagger_1.ApiResponse)({ status: 400, description: "Invalid, expired, or consumed OTP" }),
      __param(0, (0, common_1.Body)()),
      __param(1, (0, common_1.Req)()),
      __metadata("design:type", Function),
      __metadata("design:paramtypes", [auth_dto_1.ConfirmEmailVerificationDto, Object]),
      __metadata("design:returntype", Promise)
    ], AuthController.prototype, "confirmEmailVerification", null);
    __decorate([
      (0, common_1.Post)("login"),
      (0, common_1.HttpCode)(common_1.HttpStatus.OK),
      (0, throttler_1.Throttle)({ default: { limit: 10, ttl: 6e4 } }),
      (0, swagger_1.ApiOperation)({ summary: "Authenticate with email and password" }),
      (0, swagger_1.ApiResponse)({ status: 200, description: "Authenticated session issued" }),
      (0, swagger_1.ApiResponse)({ status: 401, description: "Invalid email or password" }),
      (0, swagger_1.ApiResponse)({ status: 403, description: "Email unverified or account disabled" }),
      __param(0, (0, common_1.Body)()),
      __param(1, (0, common_1.Req)()),
      __metadata("design:type", Function),
      __metadata("design:paramtypes", [auth_dto_1.LoginDto, Object]),
      __metadata("design:returntype", Promise)
    ], AuthController.prototype, "login", null);
    __decorate([
      (0, common_1.Post)("password/forgot"),
      (0, common_1.HttpCode)(common_1.HttpStatus.OK),
      (0, throttler_1.Throttle)({ default: { limit: 5, ttl: 6e4 } }),
      (0, swagger_1.ApiOperation)({
        summary: "Request a single-use password reset token (enumeration-safe)"
      }),
      (0, swagger_1.ApiResponse)({ status: 200, description: "Generic recovery confirmation" }),
      __param(0, (0, common_1.Body)()),
      __param(1, (0, common_1.Req)()),
      __metadata("design:type", Function),
      __metadata("design:paramtypes", [auth_dto_1.ForgotPasswordDto, Object]),
      __metadata("design:returntype", Promise)
    ], AuthController.prototype, "forgotPassword", null);
    __decorate([
      (0, common_1.Post)("password/reset"),
      (0, common_1.HttpCode)(common_1.HttpStatus.OK),
      (0, throttler_1.Throttle)({ default: { limit: 6, ttl: 6e4 } }),
      (0, swagger_1.ApiOperation)({
        summary: "Reset password using a single-use reset token and revoke active sessions"
      }),
      (0, swagger_1.ApiResponse)({ status: 200, description: "Password reset completed" }),
      (0, swagger_1.ApiResponse)({ status: 400, description: "Invalid, expired, or reused token" }),
      __param(0, (0, common_1.Body)()),
      __param(1, (0, common_1.Req)()),
      __metadata("design:type", Function),
      __metadata("design:paramtypes", [auth_dto_1.ResetPasswordDto, Object]),
      __metadata("design:returntype", Promise)
    ], AuthController.prototype, "resetPassword", null);
    __decorate([
      (0, common_1.Post)("password/change"),
      (0, common_1.HttpCode)(common_1.HttpStatus.OK),
      (0, common_1.UseGuards)(jwt_auth_guard_1.JwtAuthGuard),
      (0, swagger_1.ApiBearerAuth)(),
      (0, swagger_1.ApiOperation)({
        summary: "Change password for the currently authenticated user"
      }),
      __param(0, (0, current_user_decorator_1.CurrentUser)()),
      __param(1, (0, common_1.Body)()),
      __param(2, (0, common_1.Req)()),
      __metadata("design:type", Function),
      __metadata("design:paramtypes", [Object, auth_dto_1.ChangePasswordDto, Object]),
      __metadata("design:returntype", Promise)
    ], AuthController.prototype, "changePassword", null);
    __decorate([
      (0, common_1.Get)("me"),
      (0, common_1.UseGuards)(jwt_auth_guard_1.JwtAuthGuard),
      (0, swagger_1.ApiBearerAuth)(),
      (0, swagger_1.ApiOperation)({ summary: "Get the currently authenticated user profile" }),
      __param(0, (0, current_user_decorator_1.CurrentUser)()),
      __metadata("design:type", Function),
      __metadata("design:paramtypes", [Object]),
      __metadata("design:returntype", Promise)
    ], AuthController.prototype, "getMe", null);
    __decorate([
      (0, common_1.Patch)("me"),
      (0, common_1.UseGuards)(jwt_auth_guard_1.JwtAuthGuard),
      (0, swagger_1.ApiBearerAuth)(),
      (0, swagger_1.ApiOperation)({ summary: "Update the currently authenticated user profile" }),
      __param(0, (0, current_user_decorator_1.CurrentUser)()),
      __param(1, (0, common_1.Body)()),
      __param(2, (0, common_1.Req)()),
      __metadata("design:type", Function),
      __metadata("design:paramtypes", [Object, auth_dto_1.UpdateProfileDto, Object]),
      __metadata("design:returntype", Promise)
    ], AuthController.prototype, "updateMe", null);
    __decorate([
      (0, common_1.Post)("email/change/request"),
      (0, common_1.HttpCode)(common_1.HttpStatus.OK),
      (0, common_1.UseGuards)(jwt_auth_guard_1.JwtAuthGuard),
      (0, swagger_1.ApiBearerAuth)(),
      (0, throttler_1.Throttle)({ default: { limit: 5, ttl: 6e4 } }),
      (0, swagger_1.ApiOperation)({
        summary: "Request an email address change and dispatch a 6-digit OTP to the new address. Requires current password or a recent /auth/reauthenticate."
      }),
      (0, swagger_1.ApiResponse)({ status: 200, description: "Verification code dispatched to new email" }),
      (0, swagger_1.ApiResponse)({ status: 401, description: "Re-authentication required" }),
      (0, swagger_1.ApiResponse)({ status: 409, description: "Email already registered to another account" }),
      __param(0, (0, current_user_decorator_1.CurrentUser)()),
      __param(1, (0, common_1.Body)()),
      __param(2, (0, common_1.Req)()),
      __metadata("design:type", Function),
      __metadata("design:paramtypes", [Object, auth_dto_1.RequestEmailChangeDto, Object]),
      __metadata("design:returntype", Promise)
    ], AuthController.prototype, "requestEmailChange", null);
    __decorate([
      (0, common_1.Post)("email/change/confirm"),
      (0, common_1.HttpCode)(common_1.HttpStatus.OK),
      (0, common_1.UseGuards)(jwt_auth_guard_1.JwtAuthGuard),
      (0, swagger_1.ApiBearerAuth)(),
      (0, throttler_1.Throttle)({ default: { limit: 10, ttl: 6e4 } }),
      (0, swagger_1.ApiOperation)({
        summary: "Confirm the 6-digit OTP and apply the pending email address change"
      }),
      (0, swagger_1.ApiResponse)({ status: 200, description: "Email address updated" }),
      (0, swagger_1.ApiResponse)({ status: 400, description: "Invalid, expired, or consumed OTP" }),
      __param(0, (0, current_user_decorator_1.CurrentUser)()),
      __param(1, (0, common_1.Body)()),
      __param(2, (0, common_1.Req)()),
      __metadata("design:type", Function),
      __metadata("design:paramtypes", [Object, auth_dto_1.ConfirmEmailChangeDto, Object]),
      __metadata("design:returntype", Promise)
    ], AuthController.prototype, "confirmEmailChange", null);
    __decorate([
      (0, common_1.Post)("oauth/google"),
      (0, common_1.HttpCode)(common_1.HttpStatus.OK),
      (0, throttler_1.Throttle)({ default: { limit: 10, ttl: 6e4 } }),
      (0, swagger_1.ApiOperation)({
        summary: "Sign in or register with a server-verified Google ID token"
      }),
      __param(0, (0, common_1.Body)()),
      __param(1, (0, common_1.Req)()),
      __metadata("design:type", Function),
      __metadata("design:paramtypes", [auth_dto_1.GoogleOAuthDto, Object]),
      __metadata("design:returntype", Promise)
    ], AuthController.prototype, "googleOAuth", null);
    __decorate([
      (0, common_1.Post)("oauth/apple"),
      (0, common_1.HttpCode)(common_1.HttpStatus.OK),
      (0, throttler_1.Throttle)({ default: { limit: 10, ttl: 6e4 } }),
      (0, swagger_1.ApiOperation)({
        summary: "Sign in or register with a server-verified Apple identity token"
      }),
      __param(0, (0, common_1.Body)()),
      __param(1, (0, common_1.Req)()),
      __metadata("design:type", Function),
      __metadata("design:paramtypes", [auth_dto_1.AppleOAuthDto, Object]),
      __metadata("design:returntype", Promise)
    ], AuthController.prototype, "appleOAuth", null);
    __decorate([
      (0, common_1.Post)("oauth/link/google"),
      (0, common_1.HttpCode)(common_1.HttpStatus.OK),
      (0, common_1.UseGuards)(jwt_auth_guard_1.JwtAuthGuard),
      (0, swagger_1.ApiBearerAuth)(),
      (0, swagger_1.ApiOperation)({
        summary: "Link a verified Google identity to the currently authenticated user"
      }),
      __param(0, (0, current_user_decorator_1.CurrentUser)()),
      __param(1, (0, common_1.Body)()),
      __param(2, (0, common_1.Req)()),
      __metadata("design:type", Function),
      __metadata("design:paramtypes", [Object, auth_dto_1.GoogleOAuthDto, Object]),
      __metadata("design:returntype", Promise)
    ], AuthController.prototype, "linkGoogle", null);
    __decorate([
      (0, common_1.Post)("oauth/link/apple"),
      (0, common_1.HttpCode)(common_1.HttpStatus.OK),
      (0, common_1.UseGuards)(jwt_auth_guard_1.JwtAuthGuard),
      (0, swagger_1.ApiBearerAuth)(),
      (0, swagger_1.ApiOperation)({
        summary: "Link a verified Apple identity to the currently authenticated user"
      }),
      __param(0, (0, current_user_decorator_1.CurrentUser)()),
      __param(1, (0, common_1.Body)()),
      __param(2, (0, common_1.Req)()),
      __metadata("design:type", Function),
      __metadata("design:paramtypes", [Object, auth_dto_1.AppleOAuthDto, Object]),
      __metadata("design:returntype", Promise)
    ], AuthController.prototype, "linkApple", null);
    __decorate([
      (0, common_1.Delete)("oauth/:provider"),
      (0, common_1.UseGuards)(jwt_auth_guard_1.JwtAuthGuard),
      (0, swagger_1.ApiBearerAuth)(),
      (0, swagger_1.ApiOperation)({
        summary: "Unlink a social identity provider (google or apple)"
      }),
      __param(0, (0, current_user_decorator_1.CurrentUser)()),
      __param(1, (0, common_1.Param)("provider")),
      __param(2, (0, common_1.Req)()),
      __metadata("design:type", Function),
      __metadata("design:paramtypes", [Object, String, Object]),
      __metadata("design:returntype", Promise)
    ], AuthController.prototype, "unlinkOAuth", null);
    __decorate([
      (0, common_1.Post)("token/refresh"),
      (0, common_1.HttpCode)(common_1.HttpStatus.OK),
      (0, throttler_1.Throttle)({ default: { limit: 20, ttl: 6e4 } }),
      (0, swagger_1.ApiOperation)({
        summary: "Atomically rotate an opaque refresh token and issue a fresh access JWT"
      }),
      __param(0, (0, common_1.Body)()),
      __param(1, (0, common_1.Req)()),
      __metadata("design:type", Function),
      __metadata("design:paramtypes", [auth_dto_1.RefreshTokenDto, Object]),
      __metadata("design:returntype", Promise)
    ], AuthController.prototype, "refreshTokens", null);
    __decorate([
      (0, common_1.Post)("logout"),
      (0, common_1.HttpCode)(common_1.HttpStatus.OK),
      (0, common_1.UseGuards)(jwt_auth_guard_1.JwtAuthGuard),
      (0, swagger_1.ApiBearerAuth)(),
      (0, swagger_1.ApiOperation)({ summary: "Revoke the current session and its refresh tokens" }),
      __param(0, (0, current_user_decorator_1.CurrentUser)()),
      __param(1, (0, common_1.Body)()),
      __param(2, (0, common_1.Req)()),
      __metadata("design:type", Function),
      __metadata("design:paramtypes", [Object, auth_dto_1.LogoutDto, Object]),
      __metadata("design:returntype", Promise)
    ], AuthController.prototype, "logout", null);
    __decorate([
      (0, common_1.Post)("logout-all"),
      (0, common_1.HttpCode)(common_1.HttpStatus.OK),
      (0, common_1.UseGuards)(jwt_auth_guard_1.JwtAuthGuard),
      (0, swagger_1.ApiBearerAuth)(),
      (0, swagger_1.ApiOperation)({
        summary: "Revoke all active sessions across all devices for the current user"
      }),
      __param(0, (0, current_user_decorator_1.CurrentUser)()),
      __param(1, (0, common_1.Req)()),
      __metadata("design:type", Function),
      __metadata("design:paramtypes", [Object, Object]),
      __metadata("design:returntype", Promise)
    ], AuthController.prototype, "logoutAll", null);
    __decorate([
      (0, common_1.Get)("sessions"),
      (0, common_1.UseGuards)(jwt_auth_guard_1.JwtAuthGuard),
      (0, swagger_1.ApiBearerAuth)(),
      (0, swagger_1.ApiOperation)({
        summary: "List all active sessions for the currently authenticated user"
      }),
      __param(0, (0, current_user_decorator_1.CurrentUser)()),
      __metadata("design:type", Function),
      __metadata("design:paramtypes", [Object]),
      __metadata("design:returntype", Promise)
    ], AuthController.prototype, "listSessions", null);
    __decorate([
      (0, common_1.Delete)("sessions/:sessionId"),
      (0, common_1.UseGuards)(jwt_auth_guard_1.JwtAuthGuard),
      (0, swagger_1.ApiBearerAuth)(),
      (0, swagger_1.ApiOperation)({ summary: "Revoke a specific session by ID" }),
      __param(0, (0, current_user_decorator_1.CurrentUser)()),
      __param(1, (0, common_1.Param)("sessionId", new common_1.ParseUUIDPipe())),
      __param(2, (0, common_1.Req)()),
      __metadata("design:type", Function),
      __metadata("design:paramtypes", [Object, String, Object]),
      __metadata("design:returntype", Promise)
    ], AuthController.prototype, "revokeSession", null);
    __decorate([
      (0, common_1.Post)("sessions/:sessionId/report-suspicious"),
      (0, common_1.HttpCode)(common_1.HttpStatus.OK),
      (0, common_1.UseGuards)(jwt_auth_guard_1.JwtAuthGuard),
      (0, swagger_1.ApiBearerAuth)(),
      (0, swagger_1.ApiOperation)({
        summary: "Report an unknown or suspicious device session and immediately revoke it"
      }),
      __param(0, (0, current_user_decorator_1.CurrentUser)()),
      __param(1, (0, common_1.Param)("sessionId", new common_1.ParseUUIDPipe())),
      __param(2, (0, common_1.Req)()),
      __metadata("design:type", Function),
      __metadata("design:paramtypes", [Object, String, Object]),
      __metadata("design:returntype", Promise)
    ], AuthController.prototype, "reportSuspiciousSession", null);
    __decorate([
      (0, common_1.Post)("sessions/revoke-others"),
      (0, common_1.HttpCode)(common_1.HttpStatus.OK),
      (0, common_1.UseGuards)(jwt_auth_guard_1.JwtAuthGuard),
      (0, swagger_1.ApiBearerAuth)(),
      (0, swagger_1.ApiOperation)({
        summary: "Revoke all active sessions except the current device session"
      }),
      __param(0, (0, current_user_decorator_1.CurrentUser)()),
      __param(1, (0, common_1.Req)()),
      __metadata("design:type", Function),
      __metadata("design:paramtypes", [Object, Object]),
      __metadata("design:returntype", Promise)
    ], AuthController.prototype, "revokeOtherSessions", null);
    __decorate([
      (0, common_1.Post)("sessions/logout-others"),
      (0, common_1.HttpCode)(common_1.HttpStatus.OK),
      (0, common_1.UseGuards)(jwt_auth_guard_1.JwtAuthGuard),
      (0, swagger_1.ApiBearerAuth)(),
      (0, swagger_1.ApiOperation)({
        summary: "Alias: Revoke and logout all sessions except the current device session"
      }),
      __param(0, (0, current_user_decorator_1.CurrentUser)()),
      __param(1, (0, common_1.Req)()),
      __metadata("design:type", Function),
      __metadata("design:paramtypes", [Object, Object]),
      __metadata("design:returntype", Promise)
    ], AuthController.prototype, "logoutOtherSessions", null);
    __decorate([
      (0, common_1.Post)("re-authenticate"),
      (0, common_1.HttpCode)(common_1.HttpStatus.OK),
      (0, throttler_1.Throttle)({ default: { limit: 8, ttl: 6e4 } }),
      (0, common_1.UseGuards)(jwt_auth_guard_1.JwtAuthGuard),
      (0, swagger_1.ApiBearerAuth)(),
      (0, swagger_1.ApiOperation)({
        summary: "Re-authenticate the current session using password or PIN for sensitive operations"
      }),
      __param(0, (0, current_user_decorator_1.CurrentUser)()),
      __param(1, (0, common_1.Body)()),
      __param(2, (0, common_1.Req)()),
      __metadata("design:type", Function),
      __metadata("design:paramtypes", [Object, auth_dto_1.ReauthenticateDto, Object]),
      __metadata("design:returntype", Promise)
    ], AuthController.prototype, "reauthenticate", null);
    __decorate([
      (0, common_1.Post)("account/delete"),
      (0, common_1.HttpCode)(common_1.HttpStatus.OK),
      (0, throttler_1.Throttle)({ default: { limit: 4, ttl: 6e4 } }),
      (0, common_1.UseGuards)(jwt_auth_guard_1.JwtAuthGuard),
      (0, swagger_1.ApiBearerAuth)(),
      (0, swagger_1.ApiOperation)({
        summary: "Permanently delete the authenticated user account after re-authentication and group ownership transfer"
      }),
      __param(0, (0, current_user_decorator_1.CurrentUser)()),
      __param(1, (0, common_1.Body)()),
      __param(2, (0, common_1.Req)()),
      __metadata("design:type", Function),
      __metadata("design:paramtypes", [Object, auth_dto_1.DeleteAccountDto, Object]),
      __metadata("design:returntype", Promise)
    ], AuthController.prototype, "deleteAccount", null);
    exports.AuthController = AuthController = __decorate([
      (0, swagger_1.ApiTags)("Authentication & Sessions"),
      (0, common_1.Controller)("auth"),
      __metadata("design:paramtypes", [auth_service_1.AuthService])
    ], AuthController);
  }
});

// dist/auth/users-security.controller.js
var require_users_security_controller = __commonJS({
  "dist/auth/users-security.controller.js"(exports) {
    "use strict";
    var __decorate = exports && exports.__decorate || function(decorators, target, key, desc) {
      var c = arguments.length, r = c < 3 ? target : desc === null ? desc = Object.getOwnPropertyDescriptor(target, key) : desc, d;
      if (typeof Reflect === "object" && typeof Reflect.decorate === "function") r = Reflect.decorate(decorators, target, key, desc);
      else for (var i = decorators.length - 1; i >= 0; i--) if (d = decorators[i]) r = (c < 3 ? d(r) : c > 3 ? d(target, key, r) : d(target, key)) || r;
      return c > 3 && r && Object.defineProperty(target, key, r), r;
    };
    var __metadata = exports && exports.__metadata || function(k, v) {
      if (typeof Reflect === "object" && typeof Reflect.metadata === "function") return Reflect.metadata(k, v);
    };
    var __param = exports && exports.__param || function(paramIndex, decorator) {
      return function(target, key) {
        decorator(target, key, paramIndex);
      };
    };
    Object.defineProperty(exports, "__esModule", { value: true });
    exports.UsersSecurityController = void 0;
    var common_1 = __require("@nestjs/common");
    var swagger_1 = __require("@nestjs/swagger");
    var ip_throttler_guard_1 = require_ip_throttler_guard();
    var auth_service_1 = require_auth_service();
    var current_user_decorator_1 = require_current_user_decorator();
    var auth_dto_1 = require_auth_dto();
    var jwt_auth_guard_1 = require_jwt_auth_guard();
    var UsersSecurityController = class UsersSecurityController {
      authService;
      constructor(authService) {
        this.authService = authService;
      }
      extractMeta(req) {
        return (0, ip_throttler_guard_1.extractRequestMetadata)(req);
      }
      async getSecurityPreferences(user) {
        return this.authService.getSecurityPreferences(user.userId);
      }
      async updateSecurityPreferences(user, dto, req) {
        return this.authService.updateSecurityPreferences(user.userId, user.sessionId, dto, this.extractMeta(req));
      }
    };
    exports.UsersSecurityController = UsersSecurityController;
    __decorate([
      (0, common_1.Get)(),
      (0, swagger_1.ApiOperation)({
        summary: "Get biometric, PIN, re-authentication, and linked provider security settings"
      }),
      __param(0, (0, current_user_decorator_1.CurrentUser)()),
      __metadata("design:type", Function),
      __metadata("design:paramtypes", [Object]),
      __metadata("design:returntype", Promise)
    ], UsersSecurityController.prototype, "getSecurityPreferences", null);
    __decorate([
      (0, common_1.Patch)(),
      (0, swagger_1.ApiOperation)({
        summary: "Update biometric opt-in, app PIN (stored hashed with Argon2id), or lock timeout settings"
      }),
      __param(0, (0, current_user_decorator_1.CurrentUser)()),
      __param(1, (0, common_1.Body)()),
      __param(2, (0, common_1.Req)()),
      __metadata("design:type", Function),
      __metadata("design:paramtypes", [Object, auth_dto_1.UpdateSecurityPreferencesDto, Object]),
      __metadata("design:returntype", Promise)
    ], UsersSecurityController.prototype, "updateSecurityPreferences", null);
    exports.UsersSecurityController = UsersSecurityController = __decorate([
      (0, swagger_1.ApiTags)("User Security Preferences"),
      (0, common_1.Controller)("users/me/security"),
      (0, common_1.UseGuards)(jwt_auth_guard_1.JwtAuthGuard),
      (0, swagger_1.ApiBearerAuth)(),
      __metadata("design:paramtypes", [auth_service_1.AuthService])
    ], UsersSecurityController);
  }
});

// dist/auth/auth.module.js
var require_auth_module = __commonJS({
  "dist/auth/auth.module.js"(exports) {
    "use strict";
    var __decorate = exports && exports.__decorate || function(decorators, target, key, desc) {
      var c = arguments.length, r = c < 3 ? target : desc === null ? desc = Object.getOwnPropertyDescriptor(target, key) : desc, d;
      if (typeof Reflect === "object" && typeof Reflect.decorate === "function") r = Reflect.decorate(decorators, target, key, desc);
      else for (var i = decorators.length - 1; i >= 0; i--) if (d = decorators[i]) r = (c < 3 ? d(r) : c > 3 ? d(target, key, r) : d(target, key)) || r;
      return c > 3 && r && Object.defineProperty(target, key, r), r;
    };
    Object.defineProperty(exports, "__esModule", { value: true });
    exports.AuthModule = void 0;
    var common_1 = __require("@nestjs/common");
    var jwt_1 = __require("@nestjs/jwt");
    var security_logger_service_1 = require_security_logger_service();
    var auth_controller_1 = require_auth_controller();
    var auth_service_1 = require_auth_service();
    var crypto_service_1 = require_crypto_service();
    var jwt_auth_guard_1 = require_jwt_auth_guard();
    var mail_service_1 = require_mail_service();
    var oauth_verifier_service_1 = require_oauth_verifier_service();
    var users_security_controller_1 = require_users_security_controller();
    var AuthModule = class AuthModule {
    };
    exports.AuthModule = AuthModule;
    exports.AuthModule = AuthModule = __decorate([
      (0, common_1.Global)(),
      (0, common_1.Module)({
        imports: [jwt_1.JwtModule.register({})],
        controllers: [auth_controller_1.AuthController, users_security_controller_1.UsersSecurityController],
        providers: [
          auth_service_1.AuthService,
          crypto_service_1.CryptoService,
          mail_service_1.MailService,
          oauth_verifier_service_1.OAuthVerifierService,
          security_logger_service_1.SecurityLoggerService,
          jwt_auth_guard_1.JwtAuthGuard
        ],
        exports: [
          auth_service_1.AuthService,
          crypto_service_1.CryptoService,
          mail_service_1.MailService,
          oauth_verifier_service_1.OAuthVerifierService,
          security_logger_service_1.SecurityLoggerService,
          jwt_auth_guard_1.JwtAuthGuard,
          jwt_1.JwtModule
        ]
      })
    ], AuthModule);
  }
});

// dist/common/cache/cache.module.js
var require_cache_module = __commonJS({
  "dist/common/cache/cache.module.js"(exports) {
    "use strict";
    var __decorate = exports && exports.__decorate || function(decorators, target, key, desc) {
      var c = arguments.length, r = c < 3 ? target : desc === null ? desc = Object.getOwnPropertyDescriptor(target, key) : desc, d;
      if (typeof Reflect === "object" && typeof Reflect.decorate === "function") r = Reflect.decorate(decorators, target, key, desc);
      else for (var i = decorators.length - 1; i >= 0; i--) if (d = decorators[i]) r = (c < 3 ? d(r) : c > 3 ? d(target, key, r) : d(target, key)) || r;
      return c > 3 && r && Object.defineProperty(target, key, r), r;
    };
    Object.defineProperty(exports, "__esModule", { value: true });
    exports.CacheModule = void 0;
    var common_1 = __require("@nestjs/common");
    var cache_service_1 = require_cache_service();
    var CacheModule = class CacheModule {
    };
    exports.CacheModule = CacheModule;
    exports.CacheModule = CacheModule = __decorate([
      (0, common_1.Global)(),
      (0, common_1.Module)({
        providers: [cache_service_1.CacheService],
        exports: [cache_service_1.CacheService]
      })
    ], CacheModule);
  }
});

// dist/config/env.validation.js
var require_env_validation = __commonJS({
  "dist/config/env.validation.js"(exports) {
    "use strict";
    Object.defineProperty(exports, "__esModule", { value: true });
    exports.validateEnvironment = validateEnvironment;
    var DEV_FALLBACK_JWT_SECRET = "artha-local-dev-only-jwt-signing-secret-key-2026-9f8e7d6c5b4a";
    function readString(val, fallback = "") {
      if (typeof val === "string")
        return val.trim();
      if (typeof val === "number" || typeof val === "boolean")
        return String(val);
      return fallback;
    }
    function validateEnvironment(rawEnv) {
      const nodeEnvRaw = readString(rawEnv.NODE_ENV, "development");
      const NODE_ENV = nodeEnvRaw === "production" ? "production" : nodeEnvRaw === "test" ? "test" : "development";
      const isProd = NODE_ENV === "production";
      const databaseUrl = NODE_ENV === "test" ? readString(rawEnv.TEST_DATABASE_URL, "postgresql://artha:artha@localhost:5432/artha_test?schema=public") : readString(rawEnv.DATABASE_URL, "postgresql://artha:artha@localhost:5432/artha_dev?schema=public");
      if (!databaseUrl || !databaseUrl.startsWith("postgres")) {
        throw new Error("Invalid configuration: DATABASE_URL must be a valid PostgreSQL connection string.");
      }
      if (isProd && !rawEnv.DATABASE_URL) {
        throw new Error("Invalid production configuration: DATABASE_URL is required in production.");
      }
      const jwtIssuer = readString(rawEnv.JWT_ISSUER, "https://auth.artha.app");
      const jwtAudience = readString(rawEnv.JWT_AUDIENCE, "artha-mobile-client");
      if (isProd && (!rawEnv.JWT_ISSUER || !rawEnv.JWT_AUDIENCE)) {
        throw new Error("Invalid production configuration: JWT_ISSUER and JWT_AUDIENCE are required in production.");
      }
      const jwtSigningSecret = readString(rawEnv.JWT_SIGNING_SECRET, isProd ? "" : DEV_FALLBACK_JWT_SECRET);
      if (!jwtSigningSecret || jwtSigningSecret.length < 32) {
        throw new Error("Invalid configuration: JWT_SIGNING_SECRET must be at least 32 characters long.");
      }
      if (isProd && (jwtSigningSecret === DEV_FALLBACK_JWT_SECRET || jwtSigningSecret.includes("replace-with"))) {
        throw new Error("Invalid production configuration: JWT_SIGNING_SECRET must not use a development placeholder.");
      }
      const smtpUser = readString(rawEnv.SMTP_USER ?? rawEnv.ARTHA_EMAIL_ID, "");
      const smtpPass = readString(rawEnv.SMTP_PASS ?? rawEnv.ARTHA_EMAIL_APP_PASSWORD, "");
      const rawEmailProvider = readString(rawEnv.EMAIL_PROVIDER, NODE_ENV === "test" ? "local-outbox" : smtpUser && smtpPass ? "smtp" : "local-outbox");
      if (rawEmailProvider !== "smtp" && rawEmailProvider !== "local-outbox") {
        throw new Error('Invalid configuration: EMAIL_PROVIDER must be either "smtp" or "local-outbox".');
      }
      if (isProd && rawEmailProvider === "local-outbox") {
        throw new Error('Invalid production configuration: EMAIL_PROVIDER="local-outbox" is forbidden in production.');
      }
      if (isProd && (!smtpUser || !smtpPass)) {
        throw new Error("Invalid production configuration: SMTP credentials (SMTP_USER/SMTP_PASS or ARTHA_EMAIL_ID/ARTHA_EMAIL_APP_PASSWORD) are required in production.");
      }
      const parsePositiveInt = (val, fallback, name) => {
        if (val === void 0 || val === null || val === "")
          return fallback;
        const parsed = Number(val);
        if (!Number.isInteger(parsed) || parsed <= 0) {
          throw new Error(`Invalid configuration: ${name} must be a positive integer.`);
        }
        return parsed;
      };
      const parseBoundedNonNegativeInt = (val, fallback, max, name) => {
        if (val === void 0 || val === null || val === "")
          return fallback;
        const parsed = Number(val);
        if (!Number.isInteger(parsed) || parsed < 0 || parsed > max) {
          throw new Error(`Invalid configuration: ${name} must be an integer between 0 and ${max}.`);
        }
        return parsed;
      };
      const parseCsv = (val, fallback = []) => {
        if (!val || typeof val !== "string")
          return fallback;
        return val.split(",").map((s) => s.trim()).filter(Boolean);
      };
      return {
        NODE_ENV,
        PORT: parsePositiveInt(rawEnv.PORT, 3e3, "PORT"),
        CORS_ORIGINS: parseCsv(rawEnv.CORS_ORIGINS, [
          "http://localhost:3000",
          "http://localhost:8081",
          "http://10.0.2.2:3000"
        ]),
        DATABASE_URL: databaseUrl,
        DATABASE_CONNECTION_LIMIT: parsePositiveInt(rawEnv.DATABASE_CONNECTION_LIMIT, 5, "DATABASE_CONNECTION_LIMIT"),
        DATABASE_POOL_TIMEOUT_SECONDS: parsePositiveInt(rawEnv.DATABASE_POOL_TIMEOUT_SECONDS, 15, "DATABASE_POOL_TIMEOUT_SECONDS"),
        DATABASE_CONNECT_TIMEOUT_SECONDS: parsePositiveInt(rawEnv.DATABASE_CONNECT_TIMEOUT_SECONDS, 10, "DATABASE_CONNECT_TIMEOUT_SECONDS"),
        DATABASE_SSL_CA_PATH: readString(rawEnv.DATABASE_SSL_CA_PATH, ""),
        JWT_ISSUER: jwtIssuer,
        JWT_AUDIENCE: jwtAudience,
        JWT_ACCESS_TTL_SECONDS: parsePositiveInt(rawEnv.JWT_ACCESS_TTL_SECONDS ?? rawEnv.JWT_ACCESS_TTL, 900, "JWT_ACCESS_TTL_SECONDS"),
        JWT_SIGNING_SECRET: jwtSigningSecret,
        REFRESH_TOKEN_TTL_DAYS: parsePositiveInt(rawEnv.REFRESH_TOKEN_TTL_DAYS, 30, "REFRESH_TOKEN_TTL_DAYS"),
        REFRESH_TOKEN_REUSE_GRACE_SECONDS: parseBoundedNonNegativeInt(rawEnv.REFRESH_TOKEN_REUSE_GRACE_SECONDS, 20, 120, "REFRESH_TOKEN_REUSE_GRACE_SECONDS"),
        SESSION_ABSOLUTE_TTL_DAYS: parsePositiveInt(rawEnv.SESSION_ABSOLUTE_TTL_DAYS, 90, "SESSION_ABSOLUTE_TTL_DAYS"),
        REAUTH_WINDOW_SECONDS: parsePositiveInt(rawEnv.REAUTH_WINDOW_SECONDS, 300, "REAUTH_WINDOW_SECONDS"),
        OTP_EXPIRY_MINUTES: parsePositiveInt(rawEnv.OTP_EXPIRY_MINUTES, 10, "OTP_EXPIRY_MINUTES"),
        OTP_MAX_ATTEMPTS: parsePositiveInt(rawEnv.OTP_MAX_ATTEMPTS, 5, "OTP_MAX_ATTEMPTS"),
        OTP_RESEND_COOLDOWN_SECONDS: parsePositiveInt(rawEnv.OTP_RESEND_COOLDOWN_SECONDS, 60, "OTP_RESEND_COOLDOWN_SECONDS"),
        PASSWORD_MIN_LENGTH: parsePositiveInt(rawEnv.PASSWORD_MIN_LENGTH, 8, "PASSWORD_MIN_LENGTH"),
        PASSWORD_RESET_TTL_MINUTES: parsePositiveInt(rawEnv.PASSWORD_RESET_TTL_MINUTES, 30, "PASSWORD_RESET_TTL_MINUTES"),
        EMAIL_PROVIDER: rawEmailProvider,
        EMAIL_FROM: readString(rawEnv.EMAIL_FROM, smtpUser ? `Artha Security <${smtpUser}>` : "Artha Security <aartha.app@gmail.com>"),
        APP_NAME: readString(rawEnv.APP_NAME, "Artha"),
        APP_URL: readString(rawEnv.APP_URL, "https://artha.app"),
        SUPPORT_EMAIL: readString(rawEnv.SUPPORT_EMAIL, "aartha.app@gmail.com"),
        EMAIL_LOGO_URL: readString(rawEnv.EMAIL_LOGO_URL, ""),
        SMTP_HOST: readString(rawEnv.SMTP_HOST, "smtp.gmail.com"),
        SMTP_PORT: parsePositiveInt(rawEnv.SMTP_PORT, 465, "SMTP_PORT"),
        SMTP_SECURE: readString(rawEnv.SMTP_SECURE, "true").toLowerCase() !== "false",
        SMTP_USER: smtpUser,
        SMTP_PASS: smtpPass,
        GOOGLE_WEB_CLIENT_ID: readString(rawEnv.GOOGLE_WEB_CLIENT_ID, ""),
        GOOGLE_OAUTH_CLIENT_IDS: Array.from(new Set([
          readString(rawEnv.GOOGLE_WEB_CLIENT_ID, ""),
          ...parseCsv(rawEnv.GOOGLE_OAUTH_CLIENT_IDS, [])
        ].filter((id) => Boolean(id) && !id.startsWith("your-") && !id.includes("placeholder")))),
        APPLE_CLIENT_IDS: parseCsv(rawEnv.APPLE_CLIENT_IDS, [
          "com.artha.app",
          "com.frontend"
        ])
      };
    }
  }
});

// dist/email/email-preview.controller.js
var require_email_preview_controller = __commonJS({
  "dist/email/email-preview.controller.js"(exports) {
    "use strict";
    var __decorate = exports && exports.__decorate || function(decorators, target, key, desc) {
      var c = arguments.length, r = c < 3 ? target : desc === null ? desc = Object.getOwnPropertyDescriptor(target, key) : desc, d;
      if (typeof Reflect === "object" && typeof Reflect.decorate === "function") r = Reflect.decorate(decorators, target, key, desc);
      else for (var i = decorators.length - 1; i >= 0; i--) if (d = decorators[i]) r = (c < 3 ? d(r) : c > 3 ? d(target, key, r) : d(target, key)) || r;
      return c > 3 && r && Object.defineProperty(target, key, r), r;
    };
    var __metadata = exports && exports.__metadata || function(k, v) {
      if (typeof Reflect === "object" && typeof Reflect.metadata === "function") return Reflect.metadata(k, v);
    };
    var __param = exports && exports.__param || function(paramIndex, decorator) {
      return function(target, key) {
        decorator(target, key, paramIndex);
      };
    };
    Object.defineProperty(exports, "__esModule", { value: true });
    exports.EmailPreviewController = void 0;
    var common_1 = __require("@nestjs/common");
    var config_1 = __require("@nestjs/config");
    var swagger_1 = __require("@nestjs/swagger");
    var email_renderer_service_1 = require_email_renderer_service();
    var EmailPreviewController = class EmailPreviewController {
      renderer;
      configService;
      constructor(renderer, configService) {
        this.renderer = renderer;
        this.configService = configService;
      }
      assertNonProduction() {
        const nodeEnv = this.configService.get("NODE_ENV", { infer: true });
        if (nodeEnv === "production") {
          throw new common_1.NotFoundException({
            errorCode: "PREVIEW_ENDPOINT_DISABLED",
            message: "Email previews are disabled in production."
          });
        }
      }
      listPreviews() {
        this.assertNonProduction();
        const keys = this.renderer.getAllTemplateKeys();
        return {
          templates: keys.map((key) => {
            const sample = this.renderer.getSamplePreviewData(key);
            const rendered = this.renderer.render(key, sample);
            return {
              key,
              subject: rendered.subject,
              preheader: rendered.preheader,
              previewHtmlUrl: `/api/v1/email/previews/${key}`,
              previewTextUrl: `/api/v1/email/previews/${key}?format=text`
            };
          })
        };
      }
      renderPreview(templateKey, format) {
        this.assertNonProduction();
        const validKeys = this.renderer.getAllTemplateKeys();
        if (!validKeys.includes(templateKey)) {
          throw new common_1.NotFoundException({
            errorCode: "TEMPLATE_NOT_FOUND",
            message: `Template "${templateKey}" not found. Available templates: ${validKeys.join(", ")}`
          });
        }
        const key = templateKey;
        const sample = this.renderer.getSamplePreviewData(key);
        const rendered = this.renderer.render(key, sample);
        if (format === "text") {
          return `<pre style="font-family: monospace; white-space: pre-wrap; padding: 20px; line-height: 1.5;">${rendered.text}</pre>`;
        }
        return rendered.html;
      }
    };
    exports.EmailPreviewController = EmailPreviewController;
    __decorate([
      (0, common_1.Get)(),
      (0, swagger_1.ApiOperation)({
        summary: "List all available transactional email templates with live preview links (non-production only)"
      }),
      __metadata("design:type", Function),
      __metadata("design:paramtypes", []),
      __metadata("design:returntype", void 0)
    ], EmailPreviewController.prototype, "listPreviews", null);
    __decorate([
      (0, common_1.Get)(":templateKey"),
      (0, common_1.Header)("Content-Type", "text/html; charset=utf-8"),
      (0, swagger_1.ApiOperation)({
        summary: "Render live visual preview of an email template in HTML or plaintext (non-production only)"
      }),
      __param(0, (0, common_1.Param)("templateKey")),
      __param(1, (0, common_1.Query)("format")),
      __metadata("design:type", Function),
      __metadata("design:paramtypes", [String, String]),
      __metadata("design:returntype", String)
    ], EmailPreviewController.prototype, "renderPreview", null);
    exports.EmailPreviewController = EmailPreviewController = __decorate([
      (0, swagger_1.ApiTags)("Developer Tools & Email Previews"),
      (0, common_1.Controller)("email/previews"),
      __metadata("design:paramtypes", [
        email_renderer_service_1.EmailRendererService,
        config_1.ConfigService
      ])
    ], EmailPreviewController);
  }
});

// dist/email/email.module.js
var require_email_module = __commonJS({
  "dist/email/email.module.js"(exports) {
    "use strict";
    var __decorate = exports && exports.__decorate || function(decorators, target, key, desc) {
      var c = arguments.length, r = c < 3 ? target : desc === null ? desc = Object.getOwnPropertyDescriptor(target, key) : desc, d;
      if (typeof Reflect === "object" && typeof Reflect.decorate === "function") r = Reflect.decorate(decorators, target, key, desc);
      else for (var i = decorators.length - 1; i >= 0; i--) if (d = decorators[i]) r = (c < 3 ? d(r) : c > 3 ? d(target, key, r) : d(target, key)) || r;
      return c > 3 && r && Object.defineProperty(target, key, r), r;
    };
    Object.defineProperty(exports, "__esModule", { value: true });
    exports.EmailModule = void 0;
    var common_1 = __require("@nestjs/common");
    var email_preview_controller_1 = require_email_preview_controller();
    var email_renderer_service_1 = require_email_renderer_service();
    var EmailModule = class EmailModule {
    };
    exports.EmailModule = EmailModule;
    exports.EmailModule = EmailModule = __decorate([
      (0, common_1.Global)(),
      (0, common_1.Module)({
        controllers: [email_preview_controller_1.EmailPreviewController],
        providers: [email_renderer_service_1.EmailRendererService],
        exports: [email_renderer_service_1.EmailRendererService]
      })
    ], EmailModule);
  }
});

// dist/groups/group-authorization.service.js
var require_group_authorization_service = __commonJS({
  "dist/groups/group-authorization.service.js"(exports) {
    "use strict";
    var __decorate = exports && exports.__decorate || function(decorators, target, key, desc) {
      var c = arguments.length, r = c < 3 ? target : desc === null ? desc = Object.getOwnPropertyDescriptor(target, key) : desc, d;
      if (typeof Reflect === "object" && typeof Reflect.decorate === "function") r = Reflect.decorate(decorators, target, key, desc);
      else for (var i = decorators.length - 1; i >= 0; i--) if (d = decorators[i]) r = (c < 3 ? d(r) : c > 3 ? d(target, key, r) : d(target, key)) || r;
      return c > 3 && r && Object.defineProperty(target, key, r), r;
    };
    var __metadata = exports && exports.__metadata || function(k, v) {
      if (typeof Reflect === "object" && typeof Reflect.metadata === "function") return Reflect.metadata(k, v);
    };
    Object.defineProperty(exports, "__esModule", { value: true });
    exports.GroupAuthorizationService = void 0;
    var common_1 = __require("@nestjs/common");
    var client_1 = __require("@prisma/client");
    var security_logger_service_1 = require_security_logger_service();
    var prisma_service_1 = require_prisma_service();
    var ROLE_WEIGHT = {
      [client_1.GroupRole.MEMBER]: 1,
      [client_1.GroupRole.ADMIN]: 2,
      [client_1.GroupRole.OWNER]: 3
    };
    var GroupAuthorizationService = class GroupAuthorizationService {
      prisma;
      securityLogger;
      constructor(prisma, securityLogger) {
        this.prisma = prisma;
        this.securityLogger = securityLogger;
      }
      async assertGroupMembership(userId, groupId, minimumRole = client_1.GroupRole.MEMBER) {
        const group = await this.prisma.expenseGroup.findUnique({
          where: { id: groupId },
          include: {
            members: {
              where: { userId }
            }
          }
        });
        if (!group) {
          throw new common_1.NotFoundException({
            errorCode: "GROUP_NOT_FOUND",
            message: "Expense group not found."
          });
        }
        const membership = group.members[0];
        if (!membership) {
          await this.securityLogger.record({
            eventType: "UNAUTHORIZED_GROUP_ACCESS_ATTEMPT",
            userId,
            metadata: { groupId, requiredRole: minimumRole }
          });
          throw new common_1.ForbiddenException({
            errorCode: "NOT_GROUP_MEMBER",
            message: "You do not have access to this expense group."
          });
        }
        if (ROLE_WEIGHT[membership.role] < ROLE_WEIGHT[minimumRole]) {
          await this.securityLogger.record({
            eventType: "INSUFFICIENT_GROUP_ROLE",
            userId,
            metadata: {
              groupId,
              actualRole: membership.role,
              requiredRole: minimumRole
            }
          });
          throw new common_1.ForbiddenException({
            errorCode: "INSUFFICIENT_GROUP_ROLE",
            message: `This action requires ${minimumRole} privileges in the group.`
          });
        }
        return {
          ...group,
          membership
        };
      }
    };
    exports.GroupAuthorizationService = GroupAuthorizationService;
    exports.GroupAuthorizationService = GroupAuthorizationService = __decorate([
      (0, common_1.Injectable)(),
      __metadata("design:paramtypes", [
        prisma_service_1.PrismaService,
        security_logger_service_1.SecurityLoggerService
      ])
    ], GroupAuthorizationService);
  }
});

// dist/groups/dto/groups.dto.js
var require_groups_dto = __commonJS({
  "dist/groups/dto/groups.dto.js"(exports) {
    "use strict";
    var __decorate = exports && exports.__decorate || function(decorators, target, key, desc) {
      var c = arguments.length, r = c < 3 ? target : desc === null ? desc = Object.getOwnPropertyDescriptor(target, key) : desc, d;
      if (typeof Reflect === "object" && typeof Reflect.decorate === "function") r = Reflect.decorate(decorators, target, key, desc);
      else for (var i = decorators.length - 1; i >= 0; i--) if (d = decorators[i]) r = (c < 3 ? d(r) : c > 3 ? d(target, key, r) : d(target, key)) || r;
      return c > 3 && r && Object.defineProperty(target, key, r), r;
    };
    var __metadata = exports && exports.__metadata || function(k, v) {
      if (typeof Reflect === "object" && typeof Reflect.metadata === "function") return Reflect.metadata(k, v);
    };
    Object.defineProperty(exports, "__esModule", { value: true });
    exports.AddGroupMemberDto = exports.CreateGroupDto = void 0;
    var swagger_1 = __require("@nestjs/swagger");
    var client_1 = __require("@prisma/client");
    var class_validator_1 = __require("class-validator");
    var CreateGroupDto = class {
      name;
      currency;
    };
    exports.CreateGroupDto = CreateGroupDto;
    __decorate([
      (0, swagger_1.ApiProperty)({ example: "Roommates" }),
      (0, class_validator_1.IsString)(),
      (0, class_validator_1.IsNotEmpty)(),
      (0, class_validator_1.MaxLength)(80),
      __metadata("design:type", String)
    ], CreateGroupDto.prototype, "name", void 0);
    __decorate([
      (0, swagger_1.ApiPropertyOptional)({ example: "INR" }),
      (0, class_validator_1.IsOptional)(),
      (0, class_validator_1.IsString)(),
      (0, class_validator_1.Matches)(/^[A-Za-z]{3}$/, {
        message: "currency must be a 3-letter ISO 4217 currency code."
      }),
      __metadata("design:type", String)
    ], CreateGroupDto.prototype, "currency", void 0);
    var AddGroupMemberDto = class {
      userId;
      role;
    };
    exports.AddGroupMemberDto = AddGroupMemberDto;
    __decorate([
      (0, swagger_1.ApiProperty)({ description: "UUID of the user to add to the group" }),
      (0, class_validator_1.IsUUID)(),
      __metadata("design:type", String)
    ], AddGroupMemberDto.prototype, "userId", void 0);
    __decorate([
      (0, swagger_1.ApiPropertyOptional)({ enum: client_1.GroupRole, default: client_1.GroupRole.MEMBER }),
      (0, class_validator_1.IsOptional)(),
      (0, class_validator_1.IsEnum)(client_1.GroupRole),
      __metadata("design:type", String)
    ], AddGroupMemberDto.prototype, "role", void 0);
  }
});

// dist/groups/groups.controller.js
var require_groups_controller = __commonJS({
  "dist/groups/groups.controller.js"(exports) {
    "use strict";
    var __decorate = exports && exports.__decorate || function(decorators, target, key, desc) {
      var c = arguments.length, r = c < 3 ? target : desc === null ? desc = Object.getOwnPropertyDescriptor(target, key) : desc, d;
      if (typeof Reflect === "object" && typeof Reflect.decorate === "function") r = Reflect.decorate(decorators, target, key, desc);
      else for (var i = decorators.length - 1; i >= 0; i--) if (d = decorators[i]) r = (c < 3 ? d(r) : c > 3 ? d(target, key, r) : d(target, key)) || r;
      return c > 3 && r && Object.defineProperty(target, key, r), r;
    };
    var __metadata = exports && exports.__metadata || function(k, v) {
      if (typeof Reflect === "object" && typeof Reflect.metadata === "function") return Reflect.metadata(k, v);
    };
    var __param = exports && exports.__param || function(paramIndex, decorator) {
      return function(target, key) {
        decorator(target, key, paramIndex);
      };
    };
    Object.defineProperty(exports, "__esModule", { value: true });
    exports.GroupsController = void 0;
    var common_1 = __require("@nestjs/common");
    var swagger_1 = __require("@nestjs/swagger");
    var client_1 = __require("@prisma/client");
    var current_user_decorator_1 = require_current_user_decorator();
    var jwt_auth_guard_1 = require_jwt_auth_guard();
    var prisma_service_1 = require_prisma_service();
    var mail_service_1 = require_mail_service();
    var group_authorization_service_1 = require_group_authorization_service();
    var groups_dto_1 = require_groups_dto();
    var MAX_GROUP_PAGE_SIZE = 100;
    var GroupsController = class GroupsController {
      prisma;
      authz;
      mailService;
      constructor(prisma, authz, mailService) {
        this.prisma = prisma;
        this.authz = authz;
        this.mailService = mailService;
      }
      async createGroup(user, dto) {
        const group = await this.prisma.expenseGroup.create({
          data: {
            name: dto.name.trim(),
            currency: (dto.currency?.trim() || "INR").toUpperCase(),
            createdById: user.userId,
            members: {
              create: {
                userId: user.userId,
                role: client_1.GroupRole.OWNER
              }
            }
          },
          include: { members: true }
        });
        return { group };
      }
      async listMyGroups(user) {
        const groups = await this.prisma.expenseGroup.findMany({
          where: {
            members: {
              some: { userId: user.userId }
            }
          },
          include: {
            members: true
          },
          orderBy: { createdAt: "desc" },
          take: MAX_GROUP_PAGE_SIZE
        });
        return { groups };
      }
      async getGroup(user, groupId) {
        await this.authz.assertGroupMembership(user.userId, groupId, client_1.GroupRole.MEMBER);
        const group = await this.prisma.expenseGroup.findUnique({
          where: { id: groupId },
          include: {
            members: true
          }
        });
        return { group };
      }
      async addGroupMember(user, groupId, dto) {
        const callerMembership = await this.authz.assertGroupMembership(user.userId, groupId, client_1.GroupRole.ADMIN);
        const requestedRole = dto.role ?? client_1.GroupRole.MEMBER;
        if (requestedRole !== client_1.GroupRole.MEMBER && callerMembership.membership.role !== client_1.GroupRole.OWNER) {
          throw new common_1.ForbiddenException({
            errorCode: "INSUFFICIENT_GROUP_ROLE",
            message: "Only a group owner can assign ADMIN or OWNER roles."
          });
        }
        const targetUser = await this.prisma.user.findUnique({
          where: { id: dto.userId },
          select: {
            id: true,
            status: true,
            deletedAt: true,
            email: true,
            displayName: true
          }
        });
        if (!targetUser || targetUser.deletedAt !== null || targetUser.status !== client_1.UserStatus.ACTIVE) {
          throw new common_1.NotFoundException({
            errorCode: "TARGET_USER_NOT_FOUND",
            message: "The specified user could not be found or is not active."
          });
        }
        const existingTargetMembership = await this.prisma.expenseGroupMember.findUnique({
          where: {
            groupId_userId: {
              groupId,
              userId: dto.userId
            }
          }
        });
        if (existingTargetMembership?.role === client_1.GroupRole.OWNER && requestedRole !== client_1.GroupRole.OWNER) {
          throw new common_1.BadRequestException({
            errorCode: "CANNOT_DEMOTE_GROUP_OWNER",
            message: "The group owner cannot be demoted through member upsert."
          });
        }
        const member = await this.prisma.expenseGroupMember.upsert({
          where: {
            groupId_userId: {
              groupId,
              userId: dto.userId
            }
          },
          create: {
            groupId,
            userId: dto.userId,
            role: requestedRole
          },
          update: {
            role: requestedRole
          }
        });
        if (!existingTargetMembership && targetUser.email) {
          this.prisma.expenseGroup.findUnique({ where: { id: groupId }, select: { name: true } }).then((group) => {
            if (group) {
              this.mailService.sendGroupInvitationEmail({
                to: targetUser.email,
                recipientName: targetUser.displayName || "Artha Member",
                inviterName: user.displayName || "An Artha member",
                groupName: group.name,
                role: requestedRole
              }).catch(() => {
              });
            }
          }).catch(() => {
          });
        }
        return { member };
      }
    };
    exports.GroupsController = GroupsController;
    __decorate([
      (0, common_1.Post)("groups"),
      (0, swagger_1.ApiOperation)({
        summary: "Create a collaborative expense group with caller as OWNER"
      }),
      __param(0, (0, current_user_decorator_1.CurrentUser)()),
      __param(1, (0, common_1.Body)()),
      __metadata("design:type", Function),
      __metadata("design:paramtypes", [Object, groups_dto_1.CreateGroupDto]),
      __metadata("design:returntype", Promise)
    ], GroupsController.prototype, "createGroup", null);
    __decorate([
      (0, common_1.Get)("groups"),
      (0, swagger_1.ApiOperation)({
        summary: "List collaborative groups where the authenticated user is a member"
      }),
      __param(0, (0, current_user_decorator_1.CurrentUser)()),
      __metadata("design:type", Function),
      __metadata("design:paramtypes", [Object]),
      __metadata("design:returntype", Promise)
    ], GroupsController.prototype, "listMyGroups", null);
    __decorate([
      (0, common_1.Get)("groups/:groupId"),
      (0, swagger_1.ApiOperation)({
        summary: "Get group details and members (requires group membership)"
      }),
      __param(0, (0, current_user_decorator_1.CurrentUser)()),
      __param(1, (0, common_1.Param)("groupId", new common_1.ParseUUIDPipe())),
      __metadata("design:type", Function),
      __metadata("design:paramtypes", [Object, String]),
      __metadata("design:returntype", Promise)
    ], GroupsController.prototype, "getGroup", null);
    __decorate([
      (0, common_1.Post)("groups/:groupId/members"),
      (0, swagger_1.ApiOperation)({
        summary: "Add a member to a collaborative group (requires ADMIN or OWNER role)"
      }),
      __param(0, (0, current_user_decorator_1.CurrentUser)()),
      __param(1, (0, common_1.Param)("groupId", new common_1.ParseUUIDPipe())),
      __param(2, (0, common_1.Body)()),
      __metadata("design:type", Function),
      __metadata("design:paramtypes", [Object, String, groups_dto_1.AddGroupMemberDto]),
      __metadata("design:returntype", Promise)
    ], GroupsController.prototype, "addGroupMember", null);
    exports.GroupsController = GroupsController = __decorate([
      (0, swagger_1.ApiTags)("Collaborative Groups"),
      (0, swagger_1.ApiBearerAuth)(),
      (0, common_1.UseGuards)(jwt_auth_guard_1.JwtAuthGuard),
      (0, common_1.Controller)(),
      __metadata("design:paramtypes", [
        prisma_service_1.PrismaService,
        group_authorization_service_1.GroupAuthorizationService,
        mail_service_1.MailService
      ])
    ], GroupsController);
  }
});

// dist/groups/groups.module.js
var require_groups_module = __commonJS({
  "dist/groups/groups.module.js"(exports) {
    "use strict";
    var __decorate = exports && exports.__decorate || function(decorators, target, key, desc) {
      var c = arguments.length, r = c < 3 ? target : desc === null ? desc = Object.getOwnPropertyDescriptor(target, key) : desc, d;
      if (typeof Reflect === "object" && typeof Reflect.decorate === "function") r = Reflect.decorate(decorators, target, key, desc);
      else for (var i = decorators.length - 1; i >= 0; i--) if (d = decorators[i]) r = (c < 3 ? d(r) : c > 3 ? d(target, key, r) : d(target, key)) || r;
      return c > 3 && r && Object.defineProperty(target, key, r), r;
    };
    Object.defineProperty(exports, "__esModule", { value: true });
    exports.GroupsModule = void 0;
    var common_1 = __require("@nestjs/common");
    var group_authorization_service_1 = require_group_authorization_service();
    var groups_controller_1 = require_groups_controller();
    var GroupsModule = class GroupsModule {
    };
    exports.GroupsModule = GroupsModule;
    exports.GroupsModule = GroupsModule = __decorate([
      (0, common_1.Module)({
        controllers: [groups_controller_1.GroupsController],
        providers: [group_authorization_service_1.GroupAuthorizationService],
        exports: [group_authorization_service_1.GroupAuthorizationService]
      })
    ], GroupsModule);
  }
});

// dist/ledger/shared/throttle.js
var require_throttle = __commonJS({
  "dist/ledger/shared/throttle.js"(exports) {
    "use strict";
    Object.defineProperty(exports, "__esModule", { value: true });
    exports.WRITE_THROTTLE = void 0;
    exports.WRITE_THROTTLE = { default: { limit: 30, ttl: 6e4 } };
  }
});

// dist/common/money/money.js
var require_money = __commonJS({
  "dist/common/money/money.js"(exports) {
    "use strict";
    Object.defineProperty(exports, "__esModule", { value: true });
    exports.MAX_ABS_BALANCE_MINOR = exports.MAX_AMOUNT_MINOR = void 0;
    exports.parseMinorUnits = parseMinorUnits;
    exports.toMinorUnits = toMinorUnits;
    exports.IsPositiveMinorAmount = IsPositiveMinorAmount;
    exports.IsNonNegativeMinorAmount = IsNonNegativeMinorAmount;
    exports.IsSignedMinorAmount = IsSignedMinorAmount;
    exports.minorToString = minorToString;
    exports.divideRounded = divideRounded;
    exports.percentageOf = percentageOf;
    var class_validator_1 = __require("class-validator");
    exports.MAX_AMOUNT_MINOR = 10000000000000n;
    exports.MAX_ABS_BALANCE_MINOR = exports.MAX_AMOUNT_MINOR;
    var INTEGER_STRING = /^-?\d{1,20}$/;
    function parseMinorUnits(raw) {
      if (typeof raw === "bigint")
        return raw;
      if (typeof raw === "number") {
        return Number.isSafeInteger(raw) ? BigInt(raw) : void 0;
      }
      if (typeof raw === "string") {
        const trimmed = raw.trim();
        return INTEGER_STRING.test(trimmed) ? BigInt(trimmed) : void 0;
      }
      return void 0;
    }
    function toMinorUnits({ obj, key }) {
      const raw = obj[key];
      if (raw === void 0 || raw === null)
        return raw;
      return parseMinorUnits(raw) ?? raw;
    }
    function bigintInRange(name, min, max, describe, options) {
      return (0, class_validator_1.ValidateBy)({
        name,
        validator: {
          validate: (value) => typeof value === "bigint" && value >= min && value <= max,
          defaultMessage: (args) => `${args?.property} must be ${describe}, sent as an integer string of minor units (e.g. "50025" for 500.25).`
        }
      }, options);
    }
    function IsPositiveMinorAmount(options) {
      return bigintInRange("isPositiveMinorAmount", 1n, exports.MAX_AMOUNT_MINOR, `a whole number of minor units between 1 and ${exports.MAX_AMOUNT_MINOR}`, options);
    }
    function IsNonNegativeMinorAmount(options) {
      return bigintInRange("isNonNegativeMinorAmount", 0n, exports.MAX_AMOUNT_MINOR, `a whole number of minor units between 0 and ${exports.MAX_AMOUNT_MINOR}`, options);
    }
    function IsSignedMinorAmount(options) {
      return bigintInRange("isSignedMinorAmount", -exports.MAX_ABS_BALANCE_MINOR, exports.MAX_ABS_BALANCE_MINOR, `a whole number of minor units with magnitude at most ${exports.MAX_ABS_BALANCE_MINOR}`, options);
    }
    function minorToString(value) {
      return (value ?? 0n).toString();
    }
    function divideRounded(numerator, denominator) {
      if (denominator === 0n) {
        throw new RangeError("divideRounded: denominator must be non-zero");
      }
      const negative = numerator < 0n !== denominator < 0n;
      const n = numerator < 0n ? -numerator : numerator;
      const d = denominator < 0n ? -denominator : denominator;
      const quotient = (n * 2n + d) / (d * 2n);
      return negative ? -quotient : quotient;
    }
    function percentageOf(part, whole) {
      if (whole <= 0n || part <= 0n)
        return 0;
      return Number(divideRounded(part * 10000n, whole)) / 100;
    }
  }
});

// dist/common/validation/query-transforms.js
var require_query_transforms = __commonJS({
  "dist/common/validation/query-transforms.js"(exports) {
    "use strict";
    Object.defineProperty(exports, "__esModule", { value: true });
    exports.toStringList = toStringList;
    exports.toStrictBoolean = toStrictBoolean;
    exports.trimOrNull = trimOrNull;
    exports.trimToNull = trimToNull;
    function toStringList({ obj, key }) {
      const raw = obj[key];
      if (raw === void 0 || raw === null || raw === "")
        return void 0;
      const values = Array.isArray(raw) ? raw : [raw];
      if (!values.every((v) => typeof v === "string"))
        return raw;
      return values.flatMap((v) => v.split(",")).map((v) => v.trim()).filter((v) => v.length > 0);
    }
    function toStrictBoolean({ obj, key }) {
      const raw = obj[key];
      if (raw === "true" || raw === true)
        return true;
      if (raw === "false" || raw === false)
        return false;
      return raw;
    }
    function trimOrNull({ obj, key }) {
      const raw = obj[key];
      return typeof raw === "string" ? raw.trim() : raw;
    }
    function trimToNull({ obj, key }) {
      const raw = obj[key];
      if (typeof raw !== "string")
        return raw;
      const trimmed = raw.trim();
      return trimmed.length === 0 ? null : trimmed;
    }
  }
});

// dist/ledger/accounts/accounts.dto.js
var require_accounts_dto = __commonJS({
  "dist/ledger/accounts/accounts.dto.js"(exports) {
    "use strict";
    var __decorate = exports && exports.__decorate || function(decorators, target, key, desc) {
      var c = arguments.length, r = c < 3 ? target : desc === null ? desc = Object.getOwnPropertyDescriptor(target, key) : desc, d;
      if (typeof Reflect === "object" && typeof Reflect.decorate === "function") r = Reflect.decorate(decorators, target, key, desc);
      else for (var i = decorators.length - 1; i >= 0; i--) if (d = decorators[i]) r = (c < 3 ? d(r) : c > 3 ? d(target, key, r) : d(target, key)) || r;
      return c > 3 && r && Object.defineProperty(target, key, r), r;
    };
    var __metadata = exports && exports.__metadata || function(k, v) {
      if (typeof Reflect === "object" && typeof Reflect.metadata === "function") return Reflect.metadata(k, v);
    };
    Object.defineProperty(exports, "__esModule", { value: true });
    exports.ListAccountsQueryDto = exports.UpdateAccountDto = exports.CreateAccountDto = void 0;
    var swagger_1 = __require("@nestjs/swagger");
    var client_1 = __require("@prisma/client");
    var class_transformer_1 = __require("class-transformer");
    var class_validator_1 = __require("class-validator");
    var money_1 = require_money();
    var query_transforms_1 = require_query_transforms();
    var CreateAccountDto = class {
      name;
      type;
      currency;
      openingBalanceMinor;
      initialBalanceMinor;
      initialBalance;
      institution;
      isDefault;
    };
    exports.CreateAccountDto = CreateAccountDto;
    __decorate([
      (0, swagger_1.ApiProperty)({ example: "HDFC Savings", maxLength: 60 }),
      (0, class_transformer_1.Transform)(query_transforms_1.trimOrNull),
      (0, class_validator_1.IsString)(),
      (0, class_validator_1.IsNotEmpty)(),
      (0, class_validator_1.MaxLength)(60),
      __metadata("design:type", String)
    ], CreateAccountDto.prototype, "name", void 0);
    __decorate([
      (0, swagger_1.ApiProperty)({ enum: client_1.AccountType }),
      (0, class_validator_1.IsEnum)(client_1.AccountType),
      __metadata("design:type", String)
    ], CreateAccountDto.prototype, "type", void 0);
    __decorate([
      (0, swagger_1.ApiPropertyOptional)({
        example: "INR",
        default: "INR",
        description: "ISO 4217; immutable after creation."
      }),
      (0, class_validator_1.IsOptional)(),
      (0, class_transformer_1.Transform)(({ obj, key }) => typeof obj[key] === "string" ? obj[key].trim().toUpperCase() : obj[key]),
      (0, class_validator_1.Matches)(/^[A-Z]{3}$/, {
        message: "currency must be a 3-letter ISO 4217 code."
      }),
      __metadata("design:type", String)
    ], CreateAccountDto.prototype, "currency", void 0);
    __decorate([
      (0, swagger_1.ApiPropertyOptional)({
        type: String,
        example: "250000",
        description: 'Minor units as an integer string; may be negative (e.g. card balance owed). Default "0".'
      }),
      (0, class_validator_1.IsOptional)(),
      (0, class_transformer_1.Transform)(money_1.toMinorUnits),
      (0, money_1.IsSignedMinorAmount)(),
      __metadata("design:type", BigInt)
    ], CreateAccountDto.prototype, "openingBalanceMinor", void 0);
    __decorate([
      (0, swagger_1.ApiPropertyOptional)({
        type: String,
        example: "250000",
        description: "Alias for openingBalanceMinor."
      }),
      (0, class_validator_1.IsOptional)(),
      (0, class_transformer_1.Transform)(money_1.toMinorUnits),
      (0, money_1.IsSignedMinorAmount)(),
      __metadata("design:type", BigInt)
    ], CreateAccountDto.prototype, "initialBalanceMinor", void 0);
    __decorate([
      (0, swagger_1.ApiPropertyOptional)({
        description: "Alias for openingBalanceMinor."
      }),
      (0, class_validator_1.IsOptional)(),
      (0, class_transformer_1.Transform)(money_1.toMinorUnits),
      (0, money_1.IsSignedMinorAmount)(),
      __metadata("design:type", BigInt)
    ], CreateAccountDto.prototype, "initialBalance", void 0);
    __decorate([
      (0, swagger_1.ApiPropertyOptional)({
        maxLength: 60,
        nullable: true
      }),
      (0, class_validator_1.IsOptional)(),
      (0, class_transformer_1.Transform)(query_transforms_1.trimOrNull),
      (0, class_validator_1.IsString)(),
      (0, class_validator_1.MaxLength)(60),
      __metadata("design:type", Object)
    ], CreateAccountDto.prototype, "institution", void 0);
    __decorate([
      (0, swagger_1.ApiPropertyOptional)({
        description: "Make this the default account (unsets the previous default)."
      }),
      (0, class_validator_1.IsOptional)(),
      (0, class_transformer_1.Transform)(query_transforms_1.toStrictBoolean),
      (0, class_validator_1.IsBoolean)(),
      __metadata("design:type", Boolean)
    ], CreateAccountDto.prototype, "isDefault", void 0);
    var UpdateAccountDto = class {
      name;
      type;
      openingBalanceMinor;
      isDefault;
      isArchived;
    };
    exports.UpdateAccountDto = UpdateAccountDto;
    __decorate([
      (0, swagger_1.ApiPropertyOptional)({ maxLength: 60 }),
      (0, class_validator_1.IsOptional)(),
      (0, class_transformer_1.Transform)(query_transforms_1.trimOrNull),
      (0, class_validator_1.IsString)(),
      (0, class_validator_1.IsNotEmpty)(),
      (0, class_validator_1.MaxLength)(60),
      __metadata("design:type", String)
    ], UpdateAccountDto.prototype, "name", void 0);
    __decorate([
      (0, swagger_1.ApiPropertyOptional)({ enum: client_1.AccountType }),
      (0, class_validator_1.IsOptional)(),
      (0, class_validator_1.IsEnum)(client_1.AccountType),
      __metadata("design:type", String)
    ], UpdateAccountDto.prototype, "type", void 0);
    __decorate([
      (0, swagger_1.ApiPropertyOptional)({ type: String, example: "250000" }),
      (0, class_validator_1.IsOptional)(),
      (0, class_transformer_1.Transform)(money_1.toMinorUnits),
      (0, money_1.IsSignedMinorAmount)(),
      __metadata("design:type", BigInt)
    ], UpdateAccountDto.prototype, "openingBalanceMinor", void 0);
    __decorate([
      (0, swagger_1.ApiPropertyOptional)({
        description: "Only `true` is accepted; set another account as default to move it."
      }),
      (0, class_validator_1.IsOptional)(),
      (0, class_transformer_1.Transform)(query_transforms_1.toStrictBoolean),
      (0, class_validator_1.IsBoolean)(),
      __metadata("design:type", Boolean)
    ], UpdateAccountDto.prototype, "isDefault", void 0);
    __decorate([
      (0, swagger_1.ApiPropertyOptional)({
        description: "`false` un-archives. Archive with DELETE /accounts/:id."
      }),
      (0, class_validator_1.IsOptional)(),
      (0, class_transformer_1.Transform)(query_transforms_1.toStrictBoolean),
      (0, class_validator_1.IsBoolean)(),
      __metadata("design:type", Boolean)
    ], UpdateAccountDto.prototype, "isArchived", void 0);
    var ListAccountsQueryDto = class {
      includeArchived;
    };
    exports.ListAccountsQueryDto = ListAccountsQueryDto;
    __decorate([
      (0, swagger_1.ApiPropertyOptional)({ default: false }),
      (0, class_validator_1.IsOptional)(),
      (0, class_transformer_1.Transform)(query_transforms_1.toStrictBoolean),
      (0, class_validator_1.IsBoolean)(),
      __metadata("design:type", Boolean)
    ], ListAccountsQueryDto.prototype, "includeArchived", void 0);
  }
});

// dist/ledger/shared/ledger-errors.js
var require_ledger_errors = __commonJS({
  "dist/ledger/shared/ledger-errors.js"(exports) {
    "use strict";
    Object.defineProperty(exports, "__esModule", { value: true });
    exports.LedgerErrors = void 0;
    var common_1 = __require("@nestjs/common");
    exports.LedgerErrors = {
      accountNotFound: () => new common_1.NotFoundException({
        errorCode: "ACCOUNT_NOT_FOUND",
        message: "Account not found."
      }),
      categoryNotFound: () => new common_1.NotFoundException({
        errorCode: "CATEGORY_NOT_FOUND",
        message: "Category not found."
      }),
      transactionNotFound: () => new common_1.NotFoundException({
        errorCode: "TRANSACTION_NOT_FOUND",
        message: "Transaction not found."
      }),
      relatedTransactionNotFound: () => new common_1.NotFoundException({
        errorCode: "RELATED_TRANSACTION_NOT_FOUND",
        message: "The transaction being refunded was not found."
      }),
      invalidShape: (message, details) => new common_1.BadRequestException({
        errorCode: "INVALID_TRANSACTION_SHAPE",
        message,
        details
      }),
      accountArchived: () => new common_1.BadRequestException({
        errorCode: "ACCOUNT_ARCHIVED",
        message: "Archived accounts cannot be used for new or changed entries."
      }),
      categoryArchived: () => new common_1.BadRequestException({
        errorCode: "CATEGORY_ARCHIVED",
        message: "Archived categories cannot be used for new or changed entries."
      }),
      categoryTypeMismatch: (expected) => new common_1.BadRequestException({
        errorCode: "CATEGORY_TYPE_MISMATCH",
        message: `This transaction needs a category of type ${expected}.`
      }),
      currencyMismatch: () => new common_1.BadRequestException({
        errorCode: "CURRENCY_MISMATCH",
        message: "Both accounts must use the same currency."
      }),
      invalidRelatedTransaction: (message) => new common_1.BadRequestException({
        errorCode: "INVALID_RELATED_TRANSACTION",
        message
      }),
      invalidDateRange: (message) => new common_1.BadRequestException({ errorCode: "INVALID_DATE_RANGE", message }),
      invalidCursor: () => new common_1.BadRequestException({
        errorCode: "INVALID_CURSOR",
        message: "The pagination cursor is invalid or does not match the requested sort."
      }),
      idempotencyKeyReused: () => new common_1.ConflictException({
        errorCode: "IDEMPOTENCY_KEY_REUSED",
        message: "This clientTransactionId was already used for a different transaction. Generate a new id for a new entry."
      }),
      duplicateName: (what) => new common_1.ConflictException({
        errorCode: what === "account" ? "ACCOUNT_NAME_TAKEN" : "CATEGORY_NAME_TAKEN",
        message: `You already have an active ${what} with this name.`
      }),
      systemCategoryReadOnly: () => new common_1.ConflictException({
        errorCode: "SYSTEM_CATEGORY_READ_ONLY",
        message: "System categories cannot be changed."
      }),
      transactionHasRefunds: () => new common_1.ConflictException({
        errorCode: "TRANSACTION_HAS_REFUNDS",
        message: "Delete the refunds linked to this expense first."
      }),
      transactionDeleted: () => new common_1.ConflictException({
        errorCode: "TRANSACTION_DELETED",
        message: "Restore this transaction before editing it."
      }),
      refundExceedsOriginal: (remainingMinor) => new common_1.UnprocessableEntityException({
        errorCode: "REFUND_EXCEEDS_ORIGINAL",
        message: "Total refunds cannot exceed the original expense amount.",
        details: { remainingRefundableMinor: remainingMinor.toString() }
      }),
      amountBelowRefunded: (refundedMinor) => new common_1.UnprocessableEntityException({
        errorCode: "AMOUNT_BELOW_REFUNDED",
        message: "An expense cannot be reduced below the amount already refunded against it.",
        details: { refundedMinor: refundedMinor.toString() }
      })
    };
  }
});

// dist/ledger/accounts/accounts.service.js
var require_accounts_service = __commonJS({
  "dist/ledger/accounts/accounts.service.js"(exports) {
    "use strict";
    var __decorate = exports && exports.__decorate || function(decorators, target, key, desc) {
      var c = arguments.length, r = c < 3 ? target : desc === null ? desc = Object.getOwnPropertyDescriptor(target, key) : desc, d;
      if (typeof Reflect === "object" && typeof Reflect.decorate === "function") r = Reflect.decorate(decorators, target, key, desc);
      else for (var i = decorators.length - 1; i >= 0; i--) if (d = decorators[i]) r = (c < 3 ? d(r) : c > 3 ? d(target, key, r) : d(target, key)) || r;
      return c > 3 && r && Object.defineProperty(target, key, r), r;
    };
    var __metadata = exports && exports.__metadata || function(k, v) {
      if (typeof Reflect === "object" && typeof Reflect.metadata === "function") return Reflect.metadata(k, v);
    };
    Object.defineProperty(exports, "__esModule", { value: true });
    exports.AccountsService = void 0;
    var common_1 = __require("@nestjs/common");
    var client_1 = __require("@prisma/client");
    var money_1 = require_money();
    var prisma_service_1 = require_prisma_service();
    var ledger_errors_1 = require_ledger_errors();
    var DEFAULT_CASH_ACCOUNT = {
      name: "Cash",
      type: client_1.AccountType.CASH,
      currency: "INR"
    };
    function isUniqueViolation(err) {
      return err instanceof client_1.Prisma.PrismaClientKnownRequestError && err.code === "P2002";
    }
    var AccountsService = class AccountsService {
      prisma;
      constructor(prisma) {
        this.prisma = prisma;
      }
      async ensureDefaultAccount(userId) {
        const existing = await this.prisma.account.count({ where: { userId } });
        if (existing > 0)
          return;
        await this.prisma.account.createMany({
          data: [{ ...DEFAULT_CASH_ACCOUNT, userId, isDefault: true }],
          skipDuplicates: true
        });
      }
      async list(userId, includeArchived) {
        await this.ensureDefaultAccount(userId);
        const accounts = await this.prisma.account.findMany({
          where: { userId, ...includeArchived ? {} : { isArchived: false } },
          orderBy: [
            { isDefault: "desc" },
            { isArchived: "asc" },
            { createdAt: "asc" },
            { id: "asc" }
          ]
        });
        const balances = await this.balances(userId, accounts.map((a) => a.id));
        return accounts.map((a) => this.serialize(a, balances.get(a.id) ?? 0n));
      }
      async get(userId, accountId) {
        const account = await this.findOwned(userId, accountId);
        const balances = await this.balances(userId, [account.id]);
        return this.serialize(account, balances.get(account.id) ?? 0n);
      }
      async create(userId, dto) {
        try {
          const account = await this.prisma.$transaction(async (tx) => {
            const hasDefault = await tx.account.count({
              where: { userId, isDefault: true }
            });
            const makeDefault = dto.isDefault === true || hasDefault === 0;
            if (makeDefault) {
              await tx.account.updateMany({
                where: { userId, isDefault: true },
                data: { isDefault: false }
              });
            }
            return tx.account.create({
              data: {
                userId,
                name: dto.name,
                type: dto.type,
                currency: dto.currency ?? "INR",
                openingBalanceMinor: dto.openingBalanceMinor ?? dto.initialBalanceMinor ?? dto.initialBalance ?? 0n,
                isDefault: makeDefault
              }
            });
          });
          return this.serialize(account, 0n);
        } catch (err) {
          if (isUniqueViolation(err))
            throw ledger_errors_1.LedgerErrors.duplicateName("account");
          throw err;
        }
      }
      async update(userId, accountId, dto) {
        const current = await this.findOwned(userId, accountId);
        if (dto.isDefault === false) {
          throw new common_1.BadRequestException({
            errorCode: "VALIDATION_ERROR",
            message: "isDefault only accepts true. Make another account the default instead."
          });
        }
        const willBeArchived = dto.isArchived ?? current.isArchived;
        if (dto.isDefault === true && willBeArchived) {
          throw ledger_errors_1.LedgerErrors.accountArchived();
        }
        try {
          await this.prisma.$transaction(async (tx) => {
            if (dto.isDefault === true && !current.isDefault) {
              await tx.account.updateMany({
                where: { userId, isDefault: true },
                data: { isDefault: false }
              });
            }
            await tx.account.update({
              where: { id: current.id },
              data: {
                ...dto.name !== void 0 ? { name: dto.name } : {},
                ...dto.type !== void 0 ? { type: dto.type } : {},
                ...dto.openingBalanceMinor !== void 0 ? { openingBalanceMinor: dto.openingBalanceMinor } : {},
                ...dto.isDefault === true ? { isDefault: true } : {},
                ...dto.isArchived !== void 0 ? { isArchived: dto.isArchived } : {}
              }
            });
          });
        } catch (err) {
          if (isUniqueViolation(err))
            throw ledger_errors_1.LedgerErrors.duplicateName("account");
          throw err;
        }
        return this.get(userId, accountId);
      }
      async archive(userId, accountId) {
        const current = await this.findOwned(userId, accountId);
        if (!current.isArchived) {
          await this.prisma.$transaction(async (tx) => {
            await tx.account.update({
              where: { id: current.id },
              data: { isArchived: true, isDefault: false }
            });
            if (current.isDefault) {
              const successor = await tx.account.findFirst({
                where: { userId, isArchived: false },
                orderBy: [{ createdAt: "asc" }, { id: "asc" }]
              });
              if (successor) {
                await tx.account.update({
                  where: { id: successor.id },
                  data: { isDefault: true }
                });
              }
            }
          });
        }
        return this.get(userId, accountId);
      }
      async findOwned(userId, accountId, db = this.prisma) {
        const account = await db.account.findFirst({
          where: { id: accountId, userId }
        });
        if (!account)
          throw ledger_errors_1.LedgerErrors.accountNotFound();
        return account;
      }
      async balances(userId, accountIds, db = this.prisma) {
        const result = /* @__PURE__ */ new Map();
        if (accountIds.length === 0)
          return result;
        const [accounts, outflows, inflows] = await Promise.all([
          db.account.findMany({
            where: { userId, id: { in: accountIds } },
            select: { id: true, openingBalanceMinor: true }
          }),
          db.transaction.groupBy({
            by: ["sourceAccountId"],
            where: { userId, deletedAt: null, sourceAccountId: { in: accountIds } },
            _sum: { amountMinor: true }
          }),
          db.transaction.groupBy({
            by: ["destinationAccountId"],
            where: {
              userId,
              deletedAt: null,
              destinationAccountId: { in: accountIds }
            },
            _sum: { amountMinor: true }
          })
        ]);
        for (const a of accounts)
          result.set(a.id, a.openingBalanceMinor);
        for (const row of inflows) {
          if (row.destinationAccountId) {
            result.set(row.destinationAccountId, (result.get(row.destinationAccountId) ?? 0n) + (row._sum.amountMinor ?? 0n));
          }
        }
        for (const row of outflows) {
          if (row.sourceAccountId) {
            result.set(row.sourceAccountId, (result.get(row.sourceAccountId) ?? 0n) - (row._sum.amountMinor ?? 0n));
          }
        }
        return result;
      }
      serialize(account, balance) {
        return {
          id: account.id,
          name: account.name,
          type: account.type,
          currency: account.currency,
          openingBalanceMinor: (0, money_1.minorToString)(account.openingBalanceMinor),
          currentBalanceMinor: (0, money_1.minorToString)(balance),
          isDefault: account.isDefault,
          isArchived: account.isArchived,
          createdAt: account.createdAt.toISOString(),
          updatedAt: account.updatedAt.toISOString()
        };
      }
    };
    exports.AccountsService = AccountsService;
    exports.AccountsService = AccountsService = __decorate([
      (0, common_1.Injectable)(),
      __metadata("design:paramtypes", [prisma_service_1.PrismaService])
    ], AccountsService);
  }
});

// dist/ledger/accounts/accounts.controller.js
var require_accounts_controller = __commonJS({
  "dist/ledger/accounts/accounts.controller.js"(exports) {
    "use strict";
    var __decorate = exports && exports.__decorate || function(decorators, target, key, desc) {
      var c = arguments.length, r = c < 3 ? target : desc === null ? desc = Object.getOwnPropertyDescriptor(target, key) : desc, d;
      if (typeof Reflect === "object" && typeof Reflect.decorate === "function") r = Reflect.decorate(decorators, target, key, desc);
      else for (var i = decorators.length - 1; i >= 0; i--) if (d = decorators[i]) r = (c < 3 ? d(r) : c > 3 ? d(target, key, r) : d(target, key)) || r;
      return c > 3 && r && Object.defineProperty(target, key, r), r;
    };
    var __metadata = exports && exports.__metadata || function(k, v) {
      if (typeof Reflect === "object" && typeof Reflect.metadata === "function") return Reflect.metadata(k, v);
    };
    var __param = exports && exports.__param || function(paramIndex, decorator) {
      return function(target, key) {
        decorator(target, key, paramIndex);
      };
    };
    Object.defineProperty(exports, "__esModule", { value: true });
    exports.AccountsController = void 0;
    var common_1 = __require("@nestjs/common");
    var swagger_1 = __require("@nestjs/swagger");
    var throttler_1 = __require("@nestjs/throttler");
    var current_user_decorator_1 = require_current_user_decorator();
    var jwt_auth_guard_1 = require_jwt_auth_guard();
    var throttle_1 = require_throttle();
    var accounts_dto_1 = require_accounts_dto();
    var accounts_service_1 = require_accounts_service();
    var AccountsController = class AccountsController {
      accounts;
      constructor(accounts) {
        this.accounts = accounts;
      }
      async list(user, query) {
        return {
          accounts: await this.accounts.list(user.userId, query.includeArchived ?? false)
        };
      }
      async create(user, dto) {
        return { account: await this.accounts.create(user.userId, dto) };
      }
      async get(user, id) {
        return { account: await this.accounts.get(user.userId, id) };
      }
      async update(user, id, dto) {
        return { account: await this.accounts.update(user.userId, id, dto) };
      }
      async archive(user, id) {
        return { account: await this.accounts.archive(user.userId, id) };
      }
    };
    exports.AccountsController = AccountsController;
    __decorate([
      (0, common_1.Get)(),
      (0, swagger_1.ApiOperation)({
        summary: "List your accounts with current balances (creates a Cash account on first use)"
      }),
      __param(0, (0, current_user_decorator_1.CurrentUser)()),
      __param(1, (0, common_1.Query)()),
      __metadata("design:type", Function),
      __metadata("design:paramtypes", [Object, accounts_dto_1.ListAccountsQueryDto]),
      __metadata("design:returntype", Promise)
    ], AccountsController.prototype, "list", null);
    __decorate([
      (0, common_1.Post)(),
      (0, throttler_1.Throttle)(throttle_1.WRITE_THROTTLE),
      (0, swagger_1.ApiOperation)({ summary: "Create an account" }),
      __param(0, (0, current_user_decorator_1.CurrentUser)()),
      __param(1, (0, common_1.Body)()),
      __metadata("design:type", Function),
      __metadata("design:paramtypes", [Object, accounts_dto_1.CreateAccountDto]),
      __metadata("design:returntype", Promise)
    ], AccountsController.prototype, "create", null);
    __decorate([
      (0, common_1.Get)(":id"),
      (0, swagger_1.ApiOperation)({ summary: "Get one of your accounts" }),
      __param(0, (0, current_user_decorator_1.CurrentUser)()),
      __param(1, (0, common_1.Param)("id", new common_1.ParseUUIDPipe())),
      __metadata("design:type", Function),
      __metadata("design:paramtypes", [Object, String]),
      __metadata("design:returntype", Promise)
    ], AccountsController.prototype, "get", null);
    __decorate([
      (0, common_1.Patch)(":id"),
      (0, throttler_1.Throttle)(throttle_1.WRITE_THROTTLE),
      (0, swagger_1.ApiOperation)({
        summary: "Rename, retype, set default, change opening balance, or un-archive"
      }),
      __param(0, (0, current_user_decorator_1.CurrentUser)()),
      __param(1, (0, common_1.Param)("id", new common_1.ParseUUIDPipe())),
      __param(2, (0, common_1.Body)()),
      __metadata("design:type", Function),
      __metadata("design:paramtypes", [Object, String, accounts_dto_1.UpdateAccountDto]),
      __metadata("design:returntype", Promise)
    ], AccountsController.prototype, "update", null);
    __decorate([
      (0, common_1.Delete)(":id"),
      (0, throttler_1.Throttle)(throttle_1.WRITE_THROTTLE),
      (0, swagger_1.ApiOperation)({
        summary: "Archive an account (history is kept; never hard-deleted)"
      }),
      __param(0, (0, current_user_decorator_1.CurrentUser)()),
      __param(1, (0, common_1.Param)("id", new common_1.ParseUUIDPipe())),
      __metadata("design:type", Function),
      __metadata("design:paramtypes", [Object, String]),
      __metadata("design:returntype", Promise)
    ], AccountsController.prototype, "archive", null);
    exports.AccountsController = AccountsController = __decorate([
      (0, swagger_1.ApiTags)("Accounts"),
      (0, swagger_1.ApiBearerAuth)(),
      (0, common_1.UseGuards)(jwt_auth_guard_1.JwtAuthGuard),
      (0, common_1.Controller)("accounts"),
      __metadata("design:paramtypes", [accounts_service_1.AccountsService])
    ], AccountsController);
  }
});

// dist/ledger/shared/date-range.js
var require_date_range = __commonJS({
  "dist/ledger/shared/date-range.js"(exports) {
    "use strict";
    var __decorate = exports && exports.__decorate || function(decorators, target, key, desc) {
      var c = arguments.length, r = c < 3 ? target : desc === null ? desc = Object.getOwnPropertyDescriptor(target, key) : desc, d;
      if (typeof Reflect === "object" && typeof Reflect.decorate === "function") r = Reflect.decorate(decorators, target, key, desc);
      else for (var i = decorators.length - 1; i >= 0; i--) if (d = decorators[i]) r = (c < 3 ? d(r) : c > 3 ? d(target, key, r) : d(target, key)) || r;
      return c > 3 && r && Object.defineProperty(target, key, r), r;
    };
    var __metadata = exports && exports.__metadata || function(k, v) {
      if (typeof Reflect === "object" && typeof Reflect.metadata === "function") return Reflect.metadata(k, v);
    };
    Object.defineProperty(exports, "__esModule", { value: true });
    exports.DateRangeQueryDto = void 0;
    exports.resolveClosedRange = resolveClosedRange;
    exports.resolveOpenRange = resolveOpenRange;
    var swagger_1 = __require("@nestjs/swagger");
    var class_validator_1 = __require("class-validator");
    var local_calendar_1 = require_local_calendar();
    var ledger_errors_1 = require_ledger_errors();
    var LOCAL_DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;
    var DateRangeQueryDto = class {
      period;
      from;
      to;
    };
    exports.DateRangeQueryDto = DateRangeQueryDto;
    __decorate([
      (0, swagger_1.ApiPropertyOptional)({
        enum: local_calendar_1.PERIODS,
        description: "Named period in the user timezone."
      }),
      (0, class_validator_1.IsOptional)(),
      (0, class_validator_1.IsIn)(local_calendar_1.PERIODS),
      __metadata("design:type", String)
    ], DateRangeQueryDto.prototype, "period", void 0);
    __decorate([
      (0, swagger_1.ApiPropertyOptional)({
        example: "2026-11-01",
        description: "Inclusive local date."
      }),
      (0, class_validator_1.IsOptional)(),
      (0, class_validator_1.Matches)(LOCAL_DATE_REGEX, {
        message: "from must be a date in YYYY-MM-DD format."
      }),
      __metadata("design:type", String)
    ], DateRangeQueryDto.prototype, "from", void 0);
    __decorate([
      (0, swagger_1.ApiPropertyOptional)({
        example: "2026-11-30",
        description: "Inclusive local date."
      }),
      (0, class_validator_1.IsOptional)(),
      (0, class_validator_1.Matches)(LOCAL_DATE_REGEX, {
        message: "to must be a date in YYYY-MM-DD format."
      }),
      __metadata("design:type", String)
    ], DateRangeQueryDto.prototype, "to", void 0);
    function parseOrThrow(value, field) {
      const parsed = (0, local_calendar_1.parseLocalDate)(value);
      if (!parsed) {
        throw ledger_errors_1.LedgerErrors.invalidDateRange(`${field} is not a real calendar date.`);
      }
      return parsed;
    }
    function assertOrdered(from, to) {
      if ((0, local_calendar_1.compareLocalDates)(from, to) > 0) {
        throw ledger_errors_1.LedgerErrors.invalidDateRange("from must be on or before to.");
      }
    }
    function resolveClosedRange(query, timezone, options) {
      const today = (0, local_calendar_1.localDateOf)(options.now ?? /* @__PURE__ */ new Date(), timezone);
      let range;
      const hasExplicitDates = query.from !== void 0 || query.to !== void 0;
      if (query.period && query.period !== "CUSTOM") {
        if (hasExplicitDates) {
          throw ledger_errors_1.LedgerErrors.invalidDateRange("Send either period or from/to, not both.");
        }
        range = (0, local_calendar_1.resolvePeriod)(query.period, today);
      } else if (hasExplicitDates || query.period === "CUSTOM") {
        if (!query.from || !query.to) {
          throw ledger_errors_1.LedgerErrors.invalidDateRange("A custom range needs both from and to.");
        }
        range = {
          from: parseOrThrow(query.from, "from"),
          to: parseOrThrow(query.to, "to")
        };
        assertOrdered(range.from, range.to);
      } else {
        range = (0, local_calendar_1.resolvePeriod)(options.defaultPeriod, today);
      }
      if ((0, local_calendar_1.daysBetween)(range.from, range.to) + 1 > options.maxDays) {
        throw ledger_errors_1.LedgerErrors.invalidDateRange(`The range may span at most ${options.maxDays} days.`);
      }
      return { ...range, ...(0, local_calendar_1.toUtcRange)(range, timezone), timezone, today };
    }
    function resolveOpenRange(query, timezone, now = /* @__PURE__ */ new Date()) {
      if (query.period && query.period !== "CUSTOM") {
        if (query.from !== void 0 || query.to !== void 0) {
          throw ledger_errors_1.LedgerErrors.invalidDateRange("Send either period or from/to, not both.");
        }
        return (0, local_calendar_1.toUtcRange)((0, local_calendar_1.resolvePeriod)(query.period, (0, local_calendar_1.localDateOf)(now, timezone)), timezone);
      }
      const from = query.from ? parseOrThrow(query.from, "from") : void 0;
      const to = query.to ? parseOrThrow(query.to, "to") : void 0;
      if (from && to)
        assertOrdered(from, to);
      return {
        startUtc: from ? (0, local_calendar_1.toUtcRange)({ from, to: from }, timezone).startUtc : void 0,
        endUtc: to ? (0, local_calendar_1.toUtcRange)({ from: to, to }, timezone).endUtc : void 0
      };
    }
  }
});

// dist/ledger/analytics/analytics.dto.js
var require_analytics_dto = __commonJS({
  "dist/ledger/analytics/analytics.dto.js"(exports) {
    "use strict";
    var __decorate = exports && exports.__decorate || function(decorators, target, key, desc) {
      var c = arguments.length, r = c < 3 ? target : desc === null ? desc = Object.getOwnPropertyDescriptor(target, key) : desc, d;
      if (typeof Reflect === "object" && typeof Reflect.decorate === "function") r = Reflect.decorate(decorators, target, key, desc);
      else for (var i = decorators.length - 1; i >= 0; i--) if (d = decorators[i]) r = (c < 3 ? d(r) : c > 3 ? d(target, key, r) : d(target, key)) || r;
      return c > 3 && r && Object.defineProperty(target, key, r), r;
    };
    var __metadata = exports && exports.__metadata || function(k, v) {
      if (typeof Reflect === "object" && typeof Reflect.metadata === "function") return Reflect.metadata(k, v);
    };
    Object.defineProperty(exports, "__esModule", { value: true });
    exports.SummaryQueryDto = exports.CurrencyQueryDto = exports.GROUP_BY = void 0;
    var swagger_1 = __require("@nestjs/swagger");
    var class_transformer_1 = __require("class-transformer");
    var class_validator_1 = __require("class-validator");
    var date_range_1 = require_date_range();
    exports.GROUP_BY = ["DAY", "WEEK", "MONTH"];
    var upper = ({ obj, key }) => typeof obj[key] === "string" ? obj[key].trim().toUpperCase() : obj[key];
    var CurrencyQueryDto = class {
      currency;
    };
    exports.CurrencyQueryDto = CurrencyQueryDto;
    __decorate([
      (0, swagger_1.ApiPropertyOptional)({
        default: "INR",
        description: "Totals only include transactions in this currency."
      }),
      (0, class_validator_1.IsOptional)(),
      (0, class_transformer_1.Transform)(upper),
      (0, class_validator_1.Matches)(/^[A-Z]{3}$/, {
        message: "currency must be a 3-letter ISO 4217 code."
      }),
      __metadata("design:type", String)
    ], CurrencyQueryDto.prototype, "currency", void 0);
    var SummaryQueryDto = class extends date_range_1.DateRangeQueryDto {
      groupBy;
      currency;
    };
    exports.SummaryQueryDto = SummaryQueryDto;
    __decorate([
      (0, swagger_1.ApiPropertyOptional)({
        enum: exports.GROUP_BY,
        description: "Default: DAY \u2264 31 days, WEEK \u2264 120 days, else MONTH."
      }),
      (0, class_validator_1.IsOptional)(),
      (0, class_transformer_1.Transform)(upper),
      (0, class_validator_1.IsIn)(exports.GROUP_BY),
      __metadata("design:type", String)
    ], SummaryQueryDto.prototype, "groupBy", void 0);
    __decorate([
      (0, swagger_1.ApiPropertyOptional)({ default: "INR" }),
      (0, class_validator_1.IsOptional)(),
      (0, class_transformer_1.Transform)(upper),
      (0, class_validator_1.Matches)(/^[A-Z]{3}$/, {
        message: "currency must be a 3-letter ISO 4217 code."
      }),
      __metadata("design:type", String)
    ], SummaryQueryDto.prototype, "currency", void 0);
  }
});

// dist/ledger/transactions/transaction.serializer.js
var require_transaction_serializer = __commonJS({
  "dist/ledger/transactions/transaction.serializer.js"(exports) {
    "use strict";
    Object.defineProperty(exports, "__esModule", { value: true });
    exports.TRANSACTION_INCLUDE = void 0;
    exports.serializeTransaction = serializeTransaction;
    var client_1 = __require("@prisma/client");
    var money_1 = require_money();
    exports.TRANSACTION_INCLUDE = {
      category: true,
      sourceAccount: true,
      destinationAccount: true
    };
    var accountRef = (a) => a ? { id: a.id, name: a.name, type: a.type, isArchived: a.isArchived } : null;
    function serializeTransaction(t) {
      return {
        id: t.id,
        type: t.type,
        amountMinor: (0, money_1.minorToString)(t.amountMinor),
        currency: t.currency,
        occurredAt: t.occurredAt.toISOString(),
        categoryId: t.categoryId,
        category: t.category ? {
          id: t.category.id,
          name: t.category.name,
          type: t.category.type,
          icon: t.category.icon,
          color: t.category.color,
          isSystem: t.category.isSystem,
          isArchived: t.category.isArchived
        } : null,
        sourceAccountId: t.sourceAccountId,
        sourceAccount: accountRef(t.sourceAccount),
        destinationAccountId: t.destinationAccountId,
        destinationAccount: accountRef(t.destinationAccount),
        accountId: t.type === client_1.TransactionType.ADJUSTMENT ? t.destinationAccountId ?? t.sourceAccountId : null,
        direction: t.adjustmentDirection,
        paymentMethod: t.paymentMethod,
        payee: t.payee,
        note: t.note,
        relatedTransactionId: t.relatedTransactionId,
        source: t.source,
        clientTransactionId: t.clientTransactionId,
        createdAt: t.createdAt.toISOString(),
        updatedAt: t.updatedAt.toISOString(),
        deletedAt: t.deletedAt ? t.deletedAt.toISOString() : null
      };
    }
  }
});

// dist/ledger/analytics/analytics.service.js
var require_analytics_service = __commonJS({
  "dist/ledger/analytics/analytics.service.js"(exports) {
    "use strict";
    var __decorate = exports && exports.__decorate || function(decorators, target, key, desc) {
      var c = arguments.length, r = c < 3 ? target : desc === null ? desc = Object.getOwnPropertyDescriptor(target, key) : desc, d;
      if (typeof Reflect === "object" && typeof Reflect.decorate === "function") r = Reflect.decorate(decorators, target, key, desc);
      else for (var i = decorators.length - 1; i >= 0; i--) if (d = decorators[i]) r = (c < 3 ? d(r) : c > 3 ? d(target, key, r) : d(target, key)) || r;
      return c > 3 && r && Object.defineProperty(target, key, r), r;
    };
    var __metadata = exports && exports.__metadata || function(k, v) {
      if (typeof Reflect === "object" && typeof Reflect.metadata === "function") return Reflect.metadata(k, v);
    };
    Object.defineProperty(exports, "__esModule", { value: true });
    exports.AnalyticsService = void 0;
    var common_1 = __require("@nestjs/common");
    var client_1 = __require("@prisma/client");
    var money_1 = require_money();
    var local_calendar_1 = require_local_calendar();
    var prisma_service_1 = require_prisma_service();
    var accounts_service_1 = require_accounts_service();
    var date_range_1 = require_date_range();
    var ledger_errors_1 = require_ledger_errors();
    var transaction_serializer_1 = require_transaction_serializer();
    var MAX_SUMMARY_DAYS = 1100;
    var MAX_BUCKETS = { DAY: 366, WEEK: 160, MONTH: 40 };
    var HOME_TOP_CATEGORIES = 5;
    var HOME_RECENT = 5;
    function emptyTotals() {
      return {
        income: 0n,
        expense: 0n,
        refunds: 0n,
        transfers: 0n,
        adjustmentIncrease: 0n,
        adjustmentDecrease: 0n,
        count: 0
      };
    }
    function totalsView(t) {
      return {
        incomeMinor: (0, money_1.minorToString)(t.income),
        expenseMinor: (0, money_1.minorToString)(t.expense),
        refundsMinor: (0, money_1.minorToString)(t.refunds),
        netSpendingMinor: (0, money_1.minorToString)(t.expense - t.refunds),
        netFlowMinor: (0, money_1.minorToString)(t.income + t.refunds - t.expense),
        transferVolumeMinor: (0, money_1.minorToString)(t.transfers),
        adjustments: {
          increaseMinor: (0, money_1.minorToString)(t.adjustmentIncrease),
          decreaseMinor: (0, money_1.minorToString)(t.adjustmentDecrease),
          netMinor: (0, money_1.minorToString)(t.adjustmentIncrease - t.adjustmentDecrease)
        },
        transactionCount: t.count
      };
    }
    function defaultGroupBy(days) {
      if (days <= 31)
        return "DAY";
      if (days <= 120)
        return "WEEK";
      return "MONTH";
    }
    function bucketStarts(from, to, groupBy) {
      const starts = [];
      let cursor = groupBy === "DAY" ? from : groupBy === "WEEK" ? (0, local_calendar_1.startOfIsoWeek)(from) : (0, local_calendar_1.startOfMonth)(from);
      while ((0, local_calendar_1.compareLocalDates)(cursor, to) <= 0) {
        starts.push((0, local_calendar_1.formatLocalDate)(cursor));
        cursor = groupBy === "DAY" ? (0, local_calendar_1.addDays)(cursor, 1) : groupBy === "WEEK" ? (0, local_calendar_1.addDays)(cursor, 7) : (0, local_calendar_1.addMonths)(cursor, 1);
      }
      return starts;
    }
    var AnalyticsService = class AnalyticsService {
      prisma;
      accounts;
      constructor(prisma, accounts) {
        this.prisma = prisma;
        this.accounts = accounts;
      }
      async summary(userId, timezone, q) {
        const currency = q.currency ?? "INR";
        const range = (0, date_range_1.resolveClosedRange)(q, timezone, {
          defaultPeriod: "THIS_MONTH",
          maxDays: MAX_SUMMARY_DAYS
        });
        const spanDays = (0, local_calendar_1.daysBetween)(range.from, range.to) + 1;
        const groupBy = q.groupBy ?? defaultGroupBy(spanDays);
        const buckets = bucketStarts(range.from, range.to, groupBy);
        if (buckets.length > MAX_BUCKETS[groupBy]) {
          throw ledger_errors_1.LedgerErrors.invalidDateRange(`Too many ${groupBy} buckets (${buckets.length}); use a coarser groupBy or a shorter range.`);
        }
        const [totals, categories, series] = await Promise.all([
          this.totals(userId, currency, range),
          this.byCategory(userId, currency, range),
          this.series(userId, currency, range, groupBy, buckets)
        ]);
        const lastCounted = (0, local_calendar_1.compareLocalDates)(range.to, range.today) < 0 ? range.to : range.today;
        const elapsedDays = Math.max(0, (0, local_calendar_1.daysBetween)(range.from, lastCounted) + 1);
        const netSpending = totals.expense - totals.refunds;
        return {
          timezone,
          currency,
          range: this.rangeView(range),
          groupBy,
          totals: totalsView(totals),
          elapsedDays,
          averageDailySpendMinor: (0, money_1.minorToString)(elapsedDays > 0 ? (0, money_1.divideRounded)(netSpending, BigInt(elapsedDays)) : 0n),
          byCategory: categories.items,
          uncategorizedRefundsMinor: (0, money_1.minorToString)(categories.uncategorizedRefunds),
          series
        };
      }
      async home(userId, timezone, currency = "INR", now = /* @__PURE__ */ new Date()) {
        await this.accounts.ensureDefaultAccount(userId);
        const month = (0, date_range_1.resolveClosedRange)({ period: "THIS_MONTH" }, timezone, {
          defaultPeriod: "THIS_MONTH",
          maxDays: 31,
          now
        });
        const today = (0, date_range_1.resolveClosedRange)({ period: "TODAY" }, timezone, {
          defaultPeriod: "TODAY",
          maxDays: 1,
          now
        });
        const [monthTotals, todayTotals, monthCategories, recentRows, accounts] = await Promise.all([
          this.totals(userId, currency, month),
          this.totals(userId, currency, today),
          this.byCategory(userId, currency, month),
          this.prisma.transaction.findMany({
            where: { userId, deletedAt: null },
            orderBy: [{ occurredAt: "desc" }, { id: "desc" }],
            take: HOME_RECENT,
            include: transaction_serializer_1.TRANSACTION_INCLUDE
          }),
          this.accounts.list(userId, false)
        ]);
        const inCurrency = accounts.filter((a) => a.currency === currency);
        const totalBalance = inCurrency.reduce((sum, a) => sum + BigInt(a.currentBalanceMinor), 0n);
        const m = totalsView(monthTotals);
        return {
          timezone,
          currency,
          today: (0, local_calendar_1.formatLocalDate)(today.from),
          month: {
            ...this.rangeView(month),
            incomeMinor: m.incomeMinor,
            expenseMinor: m.expenseMinor,
            refundsMinor: m.refundsMinor,
            netSpendingMinor: m.netSpendingMinor,
            netFlowMinor: m.netFlowMinor
          },
          todaySpending: {
            expenseMinor: (0, money_1.minorToString)(todayTotals.expense),
            refundsMinor: (0, money_1.minorToString)(todayTotals.refunds),
            netSpendingMinor: (0, money_1.minorToString)(todayTotals.expense - todayTotals.refunds)
          },
          topExpenseCategories: monthCategories.items.slice(0, HOME_TOP_CATEGORIES),
          recentTransactions: recentRows.map(transaction_serializer_1.serializeTransaction),
          accounts,
          totalBalanceMinor: (0, money_1.minorToString)(totalBalance)
        };
      }
      rangeView(range) {
        return {
          from: (0, local_calendar_1.formatLocalDate)(range.from),
          to: (0, local_calendar_1.formatLocalDate)(range.to),
          startUtc: range.startUtc.toISOString(),
          endUtc: range.endUtc.toISOString()
        };
      }
      baseWhere(userId, currency, range) {
        return {
          userId,
          currency,
          deletedAt: null,
          occurredAt: { gte: range.startUtc, lt: range.endUtc }
        };
      }
      async totals(userId, currency, range) {
        const rows = await this.prisma.transaction.groupBy({
          by: ["type", "adjustmentDirection"],
          where: this.baseWhere(userId, currency, range),
          _sum: { amountMinor: true },
          _count: { _all: true }
        });
        const t = emptyTotals();
        for (const row of rows) {
          const sum = row._sum.amountMinor ?? 0n;
          t.count += row._count._all;
          switch (row.type) {
            case client_1.TransactionType.INCOME:
              t.income += sum;
              break;
            case client_1.TransactionType.EXPENSE:
              t.expense += sum;
              break;
            case client_1.TransactionType.REFUND:
              t.refunds += sum;
              break;
            case client_1.TransactionType.TRANSFER:
              t.transfers += sum;
              break;
            case client_1.TransactionType.ADJUSTMENT:
              if (row.adjustmentDirection === client_1.AdjustmentDirection.INCREASE)
                t.adjustmentIncrease += sum;
              else
                t.adjustmentDecrease += sum;
              break;
          }
        }
        return t;
      }
      async byCategory(userId, currency, range) {
        const rows = await this.prisma.transaction.groupBy({
          by: ["categoryId", "type"],
          where: {
            ...this.baseWhere(userId, currency, range),
            type: { in: [client_1.TransactionType.EXPENSE, client_1.TransactionType.REFUND] }
          },
          _sum: { amountMinor: true }
        });
        const perCategory = /* @__PURE__ */ new Map();
        let uncategorizedRefunds = 0n;
        for (const row of rows) {
          const sum = row._sum.amountMinor ?? 0n;
          if (!row.categoryId) {
            if (row.type === client_1.TransactionType.REFUND)
              uncategorizedRefunds += sum;
            continue;
          }
          const entry = perCategory.get(row.categoryId) ?? {
            expense: 0n,
            refunds: 0n
          };
          if (row.type === client_1.TransactionType.EXPENSE)
            entry.expense += sum;
          else
            entry.refunds += sum;
          perCategory.set(row.categoryId, entry);
        }
        const categories = await this.prisma.category.findMany({
          where: { id: { in: [...perCategory.keys()] } }
        });
        const positiveTotal = [...perCategory.values()].reduce((sum, e) => e.expense > e.refunds ? sum + (e.expense - e.refunds) : sum, 0n);
        const items = categories.map((c) => {
          const e = perCategory.get(c.id) ?? { expense: 0n, refunds: 0n };
          const net = e.expense - e.refunds;
          return { c, e, net };
        }).sort((a, b) => a.net === b.net ? a.c.name.localeCompare(b.c.name) : a.net > b.net ? -1 : 1).map(({ c, e, net }) => ({
          categoryId: c.id,
          name: c.name,
          icon: c.icon,
          color: c.color,
          isSystem: c.isSystem,
          isArchived: c.isArchived,
          expenseMinor: (0, money_1.minorToString)(e.expense),
          refundsMinor: (0, money_1.minorToString)(e.refunds),
          netSpendingMinor: (0, money_1.minorToString)(net),
          sharePercent: (0, money_1.percentageOf)(net, positiveTotal)
        }));
        return { items, uncategorizedRefunds };
      }
      async series(userId, currency, range, groupBy, buckets) {
        const unit = groupBy.toLowerCase();
        const rows = await this.prisma.$queryRaw`
      SELECT to_char(date_trunc(${unit}::text, t."occurredAt" AT TIME ZONE ${range.timezone}::text), 'YYYY-MM-DD') AS bucket,
             t."type"::text AS type,
             SUM(t."amountMinor")::text AS total
        FROM "Transaction" t
       WHERE t."userId" = ${userId}::uuid
         AND t."deletedAt" IS NULL
         AND t."currency" = ${currency}
         AND t."occurredAt" >= ${range.startUtc.toISOString()}::timestamptz
         AND t."occurredAt" < ${range.endUtc.toISOString()}::timestamptz
         AND t."type" IN ('INCOME', 'EXPENSE', 'REFUND')
       GROUP BY 1, 2`;
        const points = new Map(buckets.map((b) => [b, { income: 0n, expense: 0n, refunds: 0n }]));
        for (const row of rows) {
          const point = points.get(row.bucket);
          if (!point)
            continue;
          const total = BigInt(row.total);
          if (row.type === "INCOME")
            point.income += total;
          else if (row.type === "EXPENSE")
            point.expense += total;
          else
            point.refunds += total;
        }
        return buckets.map((bucket) => {
          const p = points.get(bucket);
          return {
            bucket,
            incomeMinor: (0, money_1.minorToString)(p.income),
            expenseMinor: (0, money_1.minorToString)(p.expense),
            refundsMinor: (0, money_1.minorToString)(p.refunds),
            netSpendingMinor: (0, money_1.minorToString)(p.expense - p.refunds)
          };
        });
      }
    };
    exports.AnalyticsService = AnalyticsService;
    exports.AnalyticsService = AnalyticsService = __decorate([
      (0, common_1.Injectable)(),
      __metadata("design:paramtypes", [
        prisma_service_1.PrismaService,
        accounts_service_1.AccountsService
      ])
    ], AnalyticsService);
  }
});

// dist/ledger/analytics/analytics.controller.js
var require_analytics_controller = __commonJS({
  "dist/ledger/analytics/analytics.controller.js"(exports) {
    "use strict";
    var __decorate = exports && exports.__decorate || function(decorators, target, key, desc) {
      var c = arguments.length, r = c < 3 ? target : desc === null ? desc = Object.getOwnPropertyDescriptor(target, key) : desc, d;
      if (typeof Reflect === "object" && typeof Reflect.decorate === "function") r = Reflect.decorate(decorators, target, key, desc);
      else for (var i = decorators.length - 1; i >= 0; i--) if (d = decorators[i]) r = (c < 3 ? d(r) : c > 3 ? d(target, key, r) : d(target, key)) || r;
      return c > 3 && r && Object.defineProperty(target, key, r), r;
    };
    var __metadata = exports && exports.__metadata || function(k, v) {
      if (typeof Reflect === "object" && typeof Reflect.metadata === "function") return Reflect.metadata(k, v);
    };
    var __param = exports && exports.__param || function(paramIndex, decorator) {
      return function(target, key) {
        decorator(target, key, paramIndex);
      };
    };
    Object.defineProperty(exports, "__esModule", { value: true });
    exports.AnalyticsController = void 0;
    var common_1 = __require("@nestjs/common");
    var swagger_1 = __require("@nestjs/swagger");
    var current_user_decorator_1 = require_current_user_decorator();
    var jwt_auth_guard_1 = require_jwt_auth_guard();
    var analytics_dto_1 = require_analytics_dto();
    var analytics_service_1 = require_analytics_service();
    var AnalyticsController = class AnalyticsController {
      analytics;
      constructor(analytics) {
        this.analytics = analytics;
      }
      async home(user, query) {
        return this.analytics.home(user.userId, user.timezone, query.currency ?? "INR");
      }
      async summary(user, query) {
        return this.analytics.summary(user.userId, user.timezone, query);
      }
    };
    exports.AnalyticsController = AnalyticsController;
    __decorate([
      (0, common_1.Get)("home"),
      (0, swagger_1.ApiOperation)({
        summary: "Home screen: this month, today, top categories, recent, balances"
      }),
      __param(0, (0, current_user_decorator_1.CurrentUser)()),
      __param(1, (0, common_1.Query)()),
      __metadata("design:type", Function),
      __metadata("design:paramtypes", [Object, analytics_dto_1.CurrencyQueryDto]),
      __metadata("design:returntype", Promise)
    ], AnalyticsController.prototype, "home", null);
    __decorate([
      (0, common_1.Get)("summary"),
      (0, swagger_1.ApiOperation)({
        summary: "Totals, category breakdown and time series for a period"
      }),
      __param(0, (0, current_user_decorator_1.CurrentUser)()),
      __param(1, (0, common_1.Query)()),
      __metadata("design:type", Function),
      __metadata("design:paramtypes", [Object, analytics_dto_1.SummaryQueryDto]),
      __metadata("design:returntype", Promise)
    ], AnalyticsController.prototype, "summary", null);
    exports.AnalyticsController = AnalyticsController = __decorate([
      (0, swagger_1.ApiTags)("Home & Analytics"),
      (0, swagger_1.ApiBearerAuth)(),
      (0, common_1.UseGuards)(jwt_auth_guard_1.JwtAuthGuard),
      (0, common_1.Controller)(),
      __metadata("design:paramtypes", [analytics_service_1.AnalyticsService])
    ], AnalyticsController);
  }
});

// dist/ledger/categories/categories.dto.js
var require_categories_dto = __commonJS({
  "dist/ledger/categories/categories.dto.js"(exports) {
    "use strict";
    var __decorate = exports && exports.__decorate || function(decorators, target, key, desc) {
      var c = arguments.length, r = c < 3 ? target : desc === null ? desc = Object.getOwnPropertyDescriptor(target, key) : desc, d;
      if (typeof Reflect === "object" && typeof Reflect.decorate === "function") r = Reflect.decorate(decorators, target, key, desc);
      else for (var i = decorators.length - 1; i >= 0; i--) if (d = decorators[i]) r = (c < 3 ? d(r) : c > 3 ? d(target, key, r) : d(target, key)) || r;
      return c > 3 && r && Object.defineProperty(target, key, r), r;
    };
    var __metadata = exports && exports.__metadata || function(k, v) {
      if (typeof Reflect === "object" && typeof Reflect.metadata === "function") return Reflect.metadata(k, v);
    };
    Object.defineProperty(exports, "__esModule", { value: true });
    exports.ListCategoriesQueryDto = exports.UpdateCategoryDto = exports.CreateCategoryDto = void 0;
    var swagger_1 = __require("@nestjs/swagger");
    var client_1 = __require("@prisma/client");
    var class_transformer_1 = __require("class-transformer");
    var class_validator_1 = __require("class-validator");
    var query_transforms_1 = require_query_transforms();
    var HEX_COLOR = /^#[0-9A-Fa-f]{6}([0-9A-Fa-f]{2})?$/;
    var ICON_NAME = /^[A-Za-z0-9_-]{1,40}$/;
    var CreateCategoryDto = class {
      name;
      type;
      icon;
      color;
      sortOrder;
    };
    exports.CreateCategoryDto = CreateCategoryDto;
    __decorate([
      (0, swagger_1.ApiProperty)({ example: "Pet Care", maxLength: 40 }),
      (0, class_transformer_1.Transform)(query_transforms_1.trimOrNull),
      (0, class_validator_1.IsString)(),
      (0, class_validator_1.IsNotEmpty)(),
      (0, class_validator_1.MaxLength)(40),
      __metadata("design:type", String)
    ], CreateCategoryDto.prototype, "name", void 0);
    __decorate([
      (0, swagger_1.ApiProperty)({ enum: client_1.CategoryType }),
      (0, class_validator_1.IsEnum)(client_1.CategoryType),
      __metadata("design:type", String)
    ], CreateCategoryDto.prototype, "type", void 0);
    __decorate([
      (0, swagger_1.ApiPropertyOptional)({ example: "PawPrint" }),
      (0, class_validator_1.IsOptional)(),
      (0, class_validator_1.Matches)(ICON_NAME, {
        message: "icon must be an icon name of letters, digits, _ or -."
      }),
      __metadata("design:type", String)
    ], CreateCategoryDto.prototype, "icon", void 0);
    __decorate([
      (0, swagger_1.ApiPropertyOptional)({ example: "#F97316" }),
      (0, class_validator_1.IsOptional)(),
      (0, class_validator_1.Matches)(HEX_COLOR, { message: "color must be a hex colour like #F97316." }),
      __metadata("design:type", String)
    ], CreateCategoryDto.prototype, "color", void 0);
    __decorate([
      (0, swagger_1.ApiPropertyOptional)({ default: 500 }),
      (0, class_validator_1.IsOptional)(),
      (0, class_validator_1.IsInt)(),
      (0, class_validator_1.Min)(0),
      (0, class_validator_1.Max)(1e5),
      __metadata("design:type", Number)
    ], CreateCategoryDto.prototype, "sortOrder", void 0);
    var UpdateCategoryDto = class {
      name;
      icon;
      color;
      sortOrder;
      isArchived;
    };
    exports.UpdateCategoryDto = UpdateCategoryDto;
    __decorate([
      (0, swagger_1.ApiPropertyOptional)({ maxLength: 40 }),
      (0, class_validator_1.IsOptional)(),
      (0, class_transformer_1.Transform)(query_transforms_1.trimOrNull),
      (0, class_validator_1.IsString)(),
      (0, class_validator_1.IsNotEmpty)(),
      (0, class_validator_1.MaxLength)(40),
      __metadata("design:type", String)
    ], UpdateCategoryDto.prototype, "name", void 0);
    __decorate([
      (0, swagger_1.ApiPropertyOptional)({ nullable: true, description: "null clears" }),
      (0, class_validator_1.IsOptional)(),
      (0, class_transformer_1.Transform)(query_transforms_1.trimToNull),
      (0, class_validator_1.ValidateIf)((_, v) => v !== null),
      (0, class_validator_1.Matches)(ICON_NAME, {
        message: "icon must be an icon name of letters, digits, _ or -."
      }),
      __metadata("design:type", Object)
    ], UpdateCategoryDto.prototype, "icon", void 0);
    __decorate([
      (0, swagger_1.ApiPropertyOptional)({ nullable: true, description: "null clears" }),
      (0, class_validator_1.IsOptional)(),
      (0, class_transformer_1.Transform)(query_transforms_1.trimToNull),
      (0, class_validator_1.ValidateIf)((_, v) => v !== null),
      (0, class_validator_1.Matches)(HEX_COLOR, { message: "color must be a hex colour like #F97316." }),
      __metadata("design:type", Object)
    ], UpdateCategoryDto.prototype, "color", void 0);
    __decorate([
      (0, swagger_1.ApiPropertyOptional)(),
      (0, class_validator_1.IsOptional)(),
      (0, class_validator_1.IsInt)(),
      (0, class_validator_1.Min)(0),
      (0, class_validator_1.Max)(1e5),
      __metadata("design:type", Number)
    ], UpdateCategoryDto.prototype, "sortOrder", void 0);
    __decorate([
      (0, swagger_1.ApiPropertyOptional)({
        description: "`false` un-archives. Archive with DELETE /categories/:id."
      }),
      (0, class_validator_1.IsOptional)(),
      (0, class_transformer_1.Transform)(query_transforms_1.toStrictBoolean),
      (0, class_validator_1.IsBoolean)(),
      __metadata("design:type", Boolean)
    ], UpdateCategoryDto.prototype, "isArchived", void 0);
    var ListCategoriesQueryDto = class {
      type;
      includeArchived;
    };
    exports.ListCategoriesQueryDto = ListCategoriesQueryDto;
    __decorate([
      (0, swagger_1.ApiPropertyOptional)({ enum: client_1.CategoryType }),
      (0, class_validator_1.IsOptional)(),
      (0, class_validator_1.IsEnum)(client_1.CategoryType),
      __metadata("design:type", String)
    ], ListCategoriesQueryDto.prototype, "type", void 0);
    __decorate([
      (0, swagger_1.ApiPropertyOptional)({ default: false }),
      (0, class_validator_1.IsOptional)(),
      (0, class_transformer_1.Transform)(query_transforms_1.toStrictBoolean),
      (0, class_validator_1.IsBoolean)(),
      __metadata("design:type", Boolean)
    ], ListCategoriesQueryDto.prototype, "includeArchived", void 0);
  }
});

// dist/ledger/categories/categories.service.js
var require_categories_service = __commonJS({
  "dist/ledger/categories/categories.service.js"(exports) {
    "use strict";
    var __decorate = exports && exports.__decorate || function(decorators, target, key, desc) {
      var c = arguments.length, r = c < 3 ? target : desc === null ? desc = Object.getOwnPropertyDescriptor(target, key) : desc, d;
      if (typeof Reflect === "object" && typeof Reflect.decorate === "function") r = Reflect.decorate(decorators, target, key, desc);
      else for (var i = decorators.length - 1; i >= 0; i--) if (d = decorators[i]) r = (c < 3 ? d(r) : c > 3 ? d(target, key, r) : d(target, key)) || r;
      return c > 3 && r && Object.defineProperty(target, key, r), r;
    };
    var __metadata = exports && exports.__metadata || function(k, v) {
      if (typeof Reflect === "object" && typeof Reflect.metadata === "function") return Reflect.metadata(k, v);
    };
    var CategoriesService_1;
    Object.defineProperty(exports, "__esModule", { value: true });
    exports.CategoriesService = void 0;
    exports.visibleTo = visibleTo;
    var common_1 = __require("@nestjs/common");
    var client_1 = __require("@prisma/client");
    var prisma_service_1 = require_prisma_service();
    var ledger_errors_1 = require_ledger_errors();
    function visibleTo(userId) {
      return { OR: [{ isSystem: true }, { userId }] };
    }
    var CategoriesService = CategoriesService_1 = class CategoriesService {
      prisma;
      constructor(prisma) {
        this.prisma = prisma;
      }
      async list(userId, filter) {
        const categories = await this.prisma.category.findMany({
          where: {
            AND: [
              visibleTo(userId),
              filter.type ? { type: filter.type } : {},
              filter.includeArchived ? {} : { isArchived: false }
            ]
          },
          orderBy: [
            { type: "asc" },
            { isSystem: "desc" },
            { sortOrder: "asc" },
            { name: "asc" },
            { id: "asc" }
          ]
        });
        return categories.map((c) => CategoriesService_1.serialize(c));
      }
      async create(userId, dto) {
        await this.assertNameFree(userId, dto.type, dto.name);
        try {
          const created = await this.prisma.category.create({
            data: {
              userId,
              name: dto.name,
              type: dto.type,
              icon: dto.icon ?? null,
              color: dto.color ?? null,
              sortOrder: dto.sortOrder ?? 500,
              isSystem: false
            }
          });
          return CategoriesService_1.serialize(created);
        } catch (err) {
          if (err instanceof client_1.Prisma.PrismaClientKnownRequestError && err.code === "P2002") {
            throw ledger_errors_1.LedgerErrors.duplicateName("category");
          }
          throw err;
        }
      }
      async update(userId, categoryId, dto) {
        const current = await this.findEditable(userId, categoryId);
        const nextName = dto.name ?? current.name;
        const nextArchived = dto.isArchived ?? current.isArchived;
        const nameOrStateChanged = nextName.toLowerCase() !== current.name.toLowerCase() || current.isArchived && !nextArchived;
        if (!nextArchived && nameOrStateChanged) {
          await this.assertNameFree(userId, current.type, nextName, current.id);
        }
        try {
          const updated = await this.prisma.category.update({
            where: { id: current.id },
            data: {
              ...dto.name !== void 0 ? { name: dto.name } : {},
              ...dto.icon !== void 0 ? { icon: dto.icon } : {},
              ...dto.color !== void 0 ? { color: dto.color } : {},
              ...dto.sortOrder !== void 0 ? { sortOrder: dto.sortOrder } : {},
              ...dto.isArchived !== void 0 ? { isArchived: dto.isArchived } : {}
            }
          });
          return CategoriesService_1.serialize(updated);
        } catch (err) {
          if (err instanceof client_1.Prisma.PrismaClientKnownRequestError && err.code === "P2002") {
            throw ledger_errors_1.LedgerErrors.duplicateName("category");
          }
          throw err;
        }
      }
      async archive(userId, categoryId) {
        const current = await this.findEditable(userId, categoryId);
        const updated = current.isArchived ? current : await this.prisma.category.update({
          where: { id: current.id },
          data: { isArchived: true }
        });
        return CategoriesService_1.serialize(updated);
      }
      async findVisible(userId, categoryId, db = this.prisma) {
        const category = await db.category.findFirst({
          where: { AND: [{ id: categoryId }, visibleTo(userId)] }
        });
        if (!category)
          throw ledger_errors_1.LedgerErrors.categoryNotFound();
        return category;
      }
      async findEditable(userId, categoryId) {
        const category = await this.findVisible(userId, categoryId);
        if (category.isSystem)
          throw ledger_errors_1.LedgerErrors.systemCategoryReadOnly();
        return category;
      }
      async assertNameFree(userId, type, name, excludeId) {
        const clash = await this.prisma.category.findFirst({
          where: {
            AND: [
              visibleTo(userId),
              {
                type,
                isArchived: false,
                name: { equals: name, mode: "insensitive" }
              },
              excludeId ? { id: { not: excludeId } } : {}
            ]
          },
          select: { id: true }
        });
        if (clash)
          throw ledger_errors_1.LedgerErrors.duplicateName("category");
      }
      static serialize(c) {
        return {
          id: c.id,
          name: c.name,
          type: c.type,
          icon: c.icon,
          color: c.color,
          isSystem: c.isSystem,
          systemKey: c.systemKey,
          isArchived: c.isArchived,
          sortOrder: c.sortOrder
        };
      }
    };
    exports.CategoriesService = CategoriesService;
    exports.CategoriesService = CategoriesService = CategoriesService_1 = __decorate([
      (0, common_1.Injectable)(),
      __metadata("design:paramtypes", [prisma_service_1.PrismaService])
    ], CategoriesService);
  }
});

// dist/ledger/categories/categories.controller.js
var require_categories_controller = __commonJS({
  "dist/ledger/categories/categories.controller.js"(exports) {
    "use strict";
    var __decorate = exports && exports.__decorate || function(decorators, target, key, desc) {
      var c = arguments.length, r = c < 3 ? target : desc === null ? desc = Object.getOwnPropertyDescriptor(target, key) : desc, d;
      if (typeof Reflect === "object" && typeof Reflect.decorate === "function") r = Reflect.decorate(decorators, target, key, desc);
      else for (var i = decorators.length - 1; i >= 0; i--) if (d = decorators[i]) r = (c < 3 ? d(r) : c > 3 ? d(target, key, r) : d(target, key)) || r;
      return c > 3 && r && Object.defineProperty(target, key, r), r;
    };
    var __metadata = exports && exports.__metadata || function(k, v) {
      if (typeof Reflect === "object" && typeof Reflect.metadata === "function") return Reflect.metadata(k, v);
    };
    var __param = exports && exports.__param || function(paramIndex, decorator) {
      return function(target, key) {
        decorator(target, key, paramIndex);
      };
    };
    Object.defineProperty(exports, "__esModule", { value: true });
    exports.CategoriesController = void 0;
    var common_1 = __require("@nestjs/common");
    var swagger_1 = __require("@nestjs/swagger");
    var throttler_1 = __require("@nestjs/throttler");
    var current_user_decorator_1 = require_current_user_decorator();
    var jwt_auth_guard_1 = require_jwt_auth_guard();
    var throttle_1 = require_throttle();
    var categories_dto_1 = require_categories_dto();
    var categories_service_1 = require_categories_service();
    var CategoriesController = class CategoriesController {
      categories;
      constructor(categories) {
        this.categories = categories;
      }
      async list(user, query) {
        return {
          categories: await this.categories.list(user.userId, {
            type: query.type,
            includeArchived: query.includeArchived ?? false
          })
        };
      }
      async create(user, dto) {
        return { category: await this.categories.create(user.userId, dto) };
      }
      async update(user, id, dto) {
        return { category: await this.categories.update(user.userId, id, dto) };
      }
      async archive(user, id) {
        return { category: await this.categories.archive(user.userId, id) };
      }
    };
    exports.CategoriesController = CategoriesController;
    __decorate([
      (0, common_1.Get)(),
      (0, swagger_1.ApiOperation)({
        summary: "List system categories plus your own custom categories"
      }),
      __param(0, (0, current_user_decorator_1.CurrentUser)()),
      __param(1, (0, common_1.Query)()),
      __metadata("design:type", Function),
      __metadata("design:paramtypes", [Object, categories_dto_1.ListCategoriesQueryDto]),
      __metadata("design:returntype", Promise)
    ], CategoriesController.prototype, "list", null);
    __decorate([
      (0, common_1.Post)(),
      (0, throttler_1.Throttle)(throttle_1.WRITE_THROTTLE),
      (0, swagger_1.ApiOperation)({ summary: "Create a custom category" }),
      __param(0, (0, current_user_decorator_1.CurrentUser)()),
      __param(1, (0, common_1.Body)()),
      __metadata("design:type", Function),
      __metadata("design:paramtypes", [Object, categories_dto_1.CreateCategoryDto]),
      __metadata("design:returntype", Promise)
    ], CategoriesController.prototype, "create", null);
    __decorate([
      (0, common_1.Patch)(":id"),
      (0, throttler_1.Throttle)(throttle_1.WRITE_THROTTLE),
      (0, swagger_1.ApiOperation)({ summary: "Edit or un-archive one of your custom categories" }),
      __param(0, (0, current_user_decorator_1.CurrentUser)()),
      __param(1, (0, common_1.Param)("id", new common_1.ParseUUIDPipe())),
      __param(2, (0, common_1.Body)()),
      __metadata("design:type", Function),
      __metadata("design:paramtypes", [Object, String, categories_dto_1.UpdateCategoryDto]),
      __metadata("design:returntype", Promise)
    ], CategoriesController.prototype, "update", null);
    __decorate([
      (0, common_1.Delete)(":id"),
      (0, throttler_1.Throttle)(throttle_1.WRITE_THROTTLE),
      (0, swagger_1.ApiOperation)({
        summary: "Archive one of your custom categories (history is kept)"
      }),
      __param(0, (0, current_user_decorator_1.CurrentUser)()),
      __param(1, (0, common_1.Param)("id", new common_1.ParseUUIDPipe())),
      __metadata("design:type", Function),
      __metadata("design:paramtypes", [Object, String]),
      __metadata("design:returntype", Promise)
    ], CategoriesController.prototype, "archive", null);
    exports.CategoriesController = CategoriesController = __decorate([
      (0, swagger_1.ApiTags)("Categories"),
      (0, swagger_1.ApiBearerAuth)(),
      (0, common_1.UseGuards)(jwt_auth_guard_1.JwtAuthGuard),
      (0, common_1.Controller)("categories"),
      __metadata("design:paramtypes", [categories_service_1.CategoriesService])
    ], CategoriesController);
  }
});

// dist/ledger/transactions/transactions.dto.js
var require_transactions_dto = __commonJS({
  "dist/ledger/transactions/transactions.dto.js"(exports) {
    "use strict";
    var __decorate = exports && exports.__decorate || function(decorators, target, key, desc) {
      var c = arguments.length, r = c < 3 ? target : desc === null ? desc = Object.getOwnPropertyDescriptor(target, key) : desc, d;
      if (typeof Reflect === "object" && typeof Reflect.decorate === "function") r = Reflect.decorate(decorators, target, key, desc);
      else for (var i = decorators.length - 1; i >= 0; i--) if (d = decorators[i]) r = (c < 3 ? d(r) : c > 3 ? d(target, key, r) : d(target, key)) || r;
      return c > 3 && r && Object.defineProperty(target, key, r), r;
    };
    var __metadata = exports && exports.__metadata || function(k, v) {
      if (typeof Reflect === "object" && typeof Reflect.metadata === "function") return Reflect.metadata(k, v);
    };
    Object.defineProperty(exports, "__esModule", { value: true });
    exports.ListTransactionsQueryDto = exports.TRANSACTION_SORTS = exports.UpdateTransactionDto = exports.CreateTransactionDto = void 0;
    var swagger_1 = __require("@nestjs/swagger");
    var client_1 = __require("@prisma/client");
    var class_transformer_1 = __require("class-transformer");
    var class_validator_1 = __require("class-validator");
    var money_1 = require_money();
    var query_transforms_1 = require_query_transforms();
    var date_range_1 = require_date_range();
    var INSTANT_WITH_OFFSET = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,3})?)?(Z|[+-]\d{2}:\d{2})$/;
    var CLIENT_TXN_ID = /^[A-Za-z0-9_-]{8,64}$/;
    var TransactionFieldsDto = class {
      amountMinor;
      occurredAt;
      categoryId;
      sourceAccountId;
      destinationAccountId;
      accountId;
      direction;
      paymentMethod;
      payee;
      note;
      reason;
      amount;
      incurredAt;
      category;
      merchant;
      notes;
      originalTransactionId;
      adjustmentDirection;
      relatedTransactionId;
    };
    __decorate([
      (0, swagger_1.ApiPropertyOptional)({
        type: String,
        example: "50025",
        description: "Minor units (paise) as an integer string."
      }),
      (0, class_validator_1.ValidateIf)((_, v) => v !== void 0),
      (0, class_transformer_1.Transform)(money_1.toMinorUnits),
      (0, money_1.IsPositiveMinorAmount)(),
      __metadata("design:type", BigInt)
    ], TransactionFieldsDto.prototype, "amountMinor", void 0);
    __decorate([
      (0, swagger_1.ApiPropertyOptional)({
        example: "2026-11-15T14:30:00+05:30",
        description: "Instant with explicit offset or Z."
      }),
      (0, class_validator_1.ValidateIf)((_, v) => v !== void 0),
      (0, class_validator_1.IsISO8601)({ strict: true }, { message: "occurredAt must be an ISO-8601 date-time." }),
      (0, class_validator_1.Matches)(INSTANT_WITH_OFFSET, {
        message: "occurredAt must include a time and an explicit UTC offset (e.g. +05:30 or Z)."
      }),
      __metadata("design:type", String)
    ], TransactionFieldsDto.prototype, "occurredAt", void 0);
    __decorate([
      (0, swagger_1.ApiPropertyOptional)({ format: "uuid", nullable: true }),
      (0, class_validator_1.IsOptional)(),
      (0, class_validator_1.IsUUID)(),
      __metadata("design:type", Object)
    ], TransactionFieldsDto.prototype, "categoryId", void 0);
    __decorate([
      (0, swagger_1.ApiPropertyOptional)({
        format: "uuid",
        description: "EXPENSE / TRANSFER: account money leaves."
      }),
      (0, class_validator_1.ValidateIf)((_, v) => v !== void 0),
      (0, class_validator_1.IsUUID)(),
      __metadata("design:type", String)
    ], TransactionFieldsDto.prototype, "sourceAccountId", void 0);
    __decorate([
      (0, swagger_1.ApiPropertyOptional)({
        format: "uuid",
        description: "INCOME / TRANSFER / REFUND: account money arrives in."
      }),
      (0, class_validator_1.ValidateIf)((_, v) => v !== void 0),
      (0, class_validator_1.IsUUID)(),
      __metadata("design:type", String)
    ], TransactionFieldsDto.prototype, "destinationAccountId", void 0);
    __decorate([
      (0, swagger_1.ApiPropertyOptional)({
        format: "uuid",
        description: "ADJUSTMENT only: the account being corrected."
      }),
      (0, class_validator_1.ValidateIf)((_, v) => v !== void 0),
      (0, class_validator_1.IsUUID)(),
      __metadata("design:type", String)
    ], TransactionFieldsDto.prototype, "accountId", void 0);
    __decorate([
      (0, swagger_1.ApiPropertyOptional)({
        enum: client_1.AdjustmentDirection,
        description: "ADJUSTMENT only."
      }),
      (0, class_validator_1.ValidateIf)((_, v) => v !== void 0),
      (0, class_validator_1.IsEnum)(client_1.AdjustmentDirection),
      __metadata("design:type", String)
    ], TransactionFieldsDto.prototype, "direction", void 0);
    __decorate([
      (0, swagger_1.ApiPropertyOptional)({ enum: client_1.PaymentMethod, nullable: true }),
      (0, class_validator_1.IsOptional)(),
      (0, class_validator_1.IsEnum)(client_1.PaymentMethod),
      __metadata("design:type", Object)
    ], TransactionFieldsDto.prototype, "paymentMethod", void 0);
    __decorate([
      (0, swagger_1.ApiPropertyOptional)({
        maxLength: 120,
        nullable: true,
        example: "Blue Tokai"
      }),
      (0, class_validator_1.IsOptional)(),
      (0, class_transformer_1.Transform)(query_transforms_1.trimToNull),
      (0, class_validator_1.IsString)(),
      (0, class_validator_1.MaxLength)(120),
      __metadata("design:type", Object)
    ], TransactionFieldsDto.prototype, "payee", void 0);
    __decorate([
      (0, swagger_1.ApiPropertyOptional)({
        maxLength: 500,
        nullable: true,
        description: "Required for ADJUSTMENT (the reason)."
      }),
      (0, class_validator_1.IsOptional)(),
      (0, class_transformer_1.Transform)(query_transforms_1.trimToNull),
      (0, class_validator_1.IsString)(),
      (0, class_validator_1.MaxLength)(500),
      __metadata("design:type", Object)
    ], TransactionFieldsDto.prototype, "note", void 0);
    __decorate([
      (0, swagger_1.ApiPropertyOptional)({
        maxLength: 500,
        nullable: true,
        description: "Alias for note (required reason for ADJUSTMENT)."
      }),
      (0, class_validator_1.IsOptional)(),
      (0, class_transformer_1.Transform)(query_transforms_1.trimToNull),
      (0, class_validator_1.IsString)(),
      (0, class_validator_1.MaxLength)(500),
      __metadata("design:type", Object)
    ], TransactionFieldsDto.prototype, "reason", void 0);
    __decorate([
      (0, swagger_1.ApiPropertyOptional)({ description: "Legacy client alias for amountMinor." }),
      (0, class_validator_1.IsOptional)(),
      __metadata("design:type", Number)
    ], TransactionFieldsDto.prototype, "amount", void 0);
    __decorate([
      (0, swagger_1.ApiPropertyOptional)({ description: "Legacy client alias for occurredAt." }),
      (0, class_validator_1.IsOptional)(),
      __metadata("design:type", String)
    ], TransactionFieldsDto.prototype, "incurredAt", void 0);
    __decorate([
      (0, swagger_1.ApiPropertyOptional)({ description: "Category name display alias." }),
      (0, class_validator_1.IsOptional)(),
      (0, class_validator_1.IsString)(),
      __metadata("design:type", String)
    ], TransactionFieldsDto.prototype, "category", void 0);
    __decorate([
      (0, swagger_1.ApiPropertyOptional)({ description: "Legacy client alias for payee." }),
      (0, class_validator_1.IsOptional)(),
      (0, class_validator_1.IsString)(),
      __metadata("design:type", String)
    ], TransactionFieldsDto.prototype, "merchant", void 0);
    __decorate([
      (0, swagger_1.ApiPropertyOptional)({ description: "Legacy client alias for note." }),
      (0, class_validator_1.IsOptional)(),
      (0, class_validator_1.IsString)(),
      __metadata("design:type", String)
    ], TransactionFieldsDto.prototype, "notes", void 0);
    __decorate([
      (0, swagger_1.ApiPropertyOptional)({ description: "Legacy client alias for relatedTransactionId." }),
      (0, class_validator_1.IsOptional)(),
      __metadata("design:type", String)
    ], TransactionFieldsDto.prototype, "originalTransactionId", void 0);
    __decorate([
      (0, swagger_1.ApiPropertyOptional)({ description: "Legacy client alias for direction." }),
      (0, class_validator_1.IsOptional)(),
      __metadata("design:type", String)
    ], TransactionFieldsDto.prototype, "adjustmentDirection", void 0);
    __decorate([
      (0, swagger_1.ApiPropertyOptional)({
        format: "uuid",
        nullable: true,
        description: "REFUND only: the EXPENSE being refunded."
      }),
      (0, class_validator_1.IsOptional)(),
      (0, class_validator_1.IsUUID)(),
      __metadata("design:type", Object)
    ], TransactionFieldsDto.prototype, "relatedTransactionId", void 0);
    var CreateTransactionDto = class extends TransactionFieldsDto {
      clientTransactionId;
      type;
    };
    exports.CreateTransactionDto = CreateTransactionDto;
    __decorate([
      (0, swagger_1.ApiProperty)({
        example: "0f8e7c4e-4a9b-4c9e-9a77-3b1d2a5c6e10",
        description: "Client-generated idempotency key (UUID recommended), unique per user. 8\u201364 chars of A-Z a-z 0-9 _ -."
      }),
      (0, class_validator_1.Matches)(CLIENT_TXN_ID, {
        message: "clientTransactionId must be 8\u201364 characters of A-Z, a-z, 0-9, _ or -."
      }),
      __metadata("design:type", String)
    ], CreateTransactionDto.prototype, "clientTransactionId", void 0);
    __decorate([
      (0, swagger_1.ApiProperty)({ enum: client_1.TransactionType }),
      (0, class_validator_1.IsEnum)(client_1.TransactionType),
      __metadata("design:type", String)
    ], CreateTransactionDto.prototype, "type", void 0);
    var UpdateTransactionDto = class extends TransactionFieldsDto {
    };
    exports.UpdateTransactionDto = UpdateTransactionDto;
    exports.TRANSACTION_SORTS = [
      "NEWEST",
      "OLDEST",
      "HIGHEST_AMOUNT",
      "LOWEST_AMOUNT"
    ];
    var ListTransactionsQueryDto = class extends date_range_1.DateRangeQueryDto {
      type;
      categoryIds;
      accountIds;
      paymentMethods;
      minAmount;
      maxAmount;
      search;
      sort;
      cursor;
      limit;
    };
    exports.ListTransactionsQueryDto = ListTransactionsQueryDto;
    __decorate([
      (0, swagger_1.ApiPropertyOptional)({
        enum: client_1.TransactionType,
        isArray: true,
        description: "Comma-separated or repeated."
      }),
      (0, class_validator_1.IsOptional)(),
      (0, class_transformer_1.Transform)(query_transforms_1.toStringList),
      (0, class_validator_1.ArrayMaxSize)(5),
      (0, class_validator_1.IsEnum)(client_1.TransactionType, { each: true }),
      __metadata("design:type", Array)
    ], ListTransactionsQueryDto.prototype, "type", void 0);
    __decorate([
      (0, swagger_1.ApiPropertyOptional)({
        type: [String],
        description: "Comma-separated or repeated UUIDs."
      }),
      (0, class_validator_1.IsOptional)(),
      (0, class_transformer_1.Transform)(query_transforms_1.toStringList),
      (0, class_validator_1.ArrayMaxSize)(50),
      (0, class_validator_1.IsUUID)("all", { each: true }),
      __metadata("design:type", Array)
    ], ListTransactionsQueryDto.prototype, "categoryIds", void 0);
    __decorate([
      (0, swagger_1.ApiPropertyOptional)({
        type: [String],
        description: "Matches source OR destination account."
      }),
      (0, class_validator_1.IsOptional)(),
      (0, class_transformer_1.Transform)(query_transforms_1.toStringList),
      (0, class_validator_1.ArrayMaxSize)(50),
      (0, class_validator_1.IsUUID)("all", { each: true }),
      __metadata("design:type", Array)
    ], ListTransactionsQueryDto.prototype, "accountIds", void 0);
    __decorate([
      (0, swagger_1.ApiPropertyOptional)({ enum: client_1.PaymentMethod, isArray: true }),
      (0, class_validator_1.IsOptional)(),
      (0, class_transformer_1.Transform)(query_transforms_1.toStringList),
      (0, class_validator_1.ArrayMaxSize)(7),
      (0, class_validator_1.IsEnum)(client_1.PaymentMethod, { each: true }),
      __metadata("design:type", Array)
    ], ListTransactionsQueryDto.prototype, "paymentMethods", void 0);
    __decorate([
      (0, swagger_1.ApiPropertyOptional)({ type: String, description: "Inclusive, minor units." }),
      (0, class_validator_1.IsOptional)(),
      (0, class_transformer_1.Transform)(money_1.toMinorUnits),
      (0, money_1.IsNonNegativeMinorAmount)(),
      __metadata("design:type", BigInt)
    ], ListTransactionsQueryDto.prototype, "minAmount", void 0);
    __decorate([
      (0, swagger_1.ApiPropertyOptional)({ type: String, description: "Inclusive, minor units." }),
      (0, class_validator_1.IsOptional)(),
      (0, class_transformer_1.Transform)(money_1.toMinorUnits),
      (0, money_1.IsNonNegativeMinorAmount)(),
      __metadata("design:type", BigInt)
    ], ListTransactionsQueryDto.prototype, "maxAmount", void 0);
    __decorate([
      (0, swagger_1.ApiPropertyOptional)({
        maxLength: 100,
        description: "Case-insensitive match on payee, note, category name."
      }),
      (0, class_validator_1.IsOptional)(),
      (0, class_transformer_1.Transform)(query_transforms_1.trimToNull),
      (0, class_validator_1.IsString)(),
      (0, class_validator_1.MaxLength)(100),
      __metadata("design:type", Object)
    ], ListTransactionsQueryDto.prototype, "search", void 0);
    __decorate([
      (0, swagger_1.ApiPropertyOptional)({ enum: exports.TRANSACTION_SORTS, default: "NEWEST" }),
      (0, class_validator_1.IsOptional)(),
      (0, class_validator_1.IsIn)(exports.TRANSACTION_SORTS),
      __metadata("design:type", String)
    ], ListTransactionsQueryDto.prototype, "sort", void 0);
    __decorate([
      (0, swagger_1.ApiPropertyOptional)({
        description: "Opaque; pass nextCursor from the previous page unchanged."
      }),
      (0, class_validator_1.IsOptional)(),
      (0, class_validator_1.IsString)(),
      (0, class_validator_1.MaxLength)(512),
      __metadata("design:type", String)
    ], ListTransactionsQueryDto.prototype, "cursor", void 0);
    __decorate([
      (0, swagger_1.ApiPropertyOptional)({ default: 25, minimum: 1, maximum: 100 }),
      (0, class_validator_1.IsOptional)(),
      (0, class_transformer_1.Type)(() => Number),
      (0, class_validator_1.IsInt)(),
      (0, class_validator_1.Min)(1),
      (0, class_validator_1.Max)(100),
      __metadata("design:type", Number)
    ], ListTransactionsQueryDto.prototype, "limit", void 0);
  }
});

// dist/ledger/transactions/transaction-rules.js
var require_transaction_rules = __commonJS({
  "dist/ledger/transactions/transaction-rules.js"(exports) {
    "use strict";
    Object.defineProperty(exports, "__esModule", { value: true });
    exports.TYPE_RULES = void 0;
    exports.buildDraft = buildDraft;
    exports.inputFromStored = inputFromStored;
    exports.mergePatch = mergePatch;
    exports.fingerprintDraft = fingerprintDraft;
    exports.expectedCategoryType = expectedCategoryType;
    var node_crypto_1 = __require("node:crypto");
    var client_1 = __require("@prisma/client");
    var ledger_errors_1 = require_ledger_errors();
    exports.TYPE_RULES = {
      EXPENSE: {
        required: ["amountMinor", "occurredAt", "sourceAccountId", "categoryId"],
        forbidden: [
          "destinationAccountId",
          "accountId",
          "direction",
          "relatedTransactionId"
        ]
      },
      INCOME: {
        required: [
          "amountMinor",
          "occurredAt",
          "destinationAccountId",
          "categoryId"
        ],
        forbidden: [
          "sourceAccountId",
          "accountId",
          "direction",
          "relatedTransactionId"
        ]
      },
      TRANSFER: {
        required: [
          "amountMinor",
          "occurredAt",
          "sourceAccountId",
          "destinationAccountId"
        ],
        forbidden: ["categoryId", "accountId", "direction", "relatedTransactionId"]
      },
      REFUND: {
        required: ["amountMinor", "occurredAt", "destinationAccountId"],
        forbidden: ["sourceAccountId", "accountId", "direction"]
      },
      ADJUSTMENT: {
        required: ["amountMinor", "occurredAt", "accountId", "direction", "note"],
        forbidden: [
          "sourceAccountId",
          "destinationAccountId",
          "categoryId",
          "relatedTransactionId",
          "paymentMethod"
        ]
      }
    };
    var isPresent = (v) => v !== void 0 && v !== null && v !== "";
    function buildDraft(input) {
      const rule = exports.TYPE_RULES[input.type];
      const violations = [];
      for (const field of rule.required) {
        if (!isPresent(input[field])) {
          violations.push({
            field,
            message: `${field} is required for ${input.type}.`
          });
        }
      }
      for (const field of rule.forbidden) {
        if (isPresent(input[field])) {
          violations.push({
            field,
            message: `${field} is not allowed for ${input.type}.`
          });
        }
      }
      if (input.type === client_1.TransactionType.TRANSFER && isPresent(input.sourceAccountId) && input.sourceAccountId === input.destinationAccountId) {
        violations.push({
          field: "destinationAccountId",
          message: "A transfer needs two different accounts."
        });
      }
      if (violations.length > 0) {
        throw ledger_errors_1.LedgerErrors.invalidShape(violations.map((v) => v.message).join(" "), {
          fieldErrors: violations
        });
      }
      const isAdjustment = input.type === client_1.TransactionType.ADJUSTMENT;
      const direction = isAdjustment ? input.direction : null;
      return {
        type: input.type,
        amountMinor: input.amountMinor,
        occurredAt: input.occurredAt,
        categoryId: input.categoryId ?? null,
        sourceAccountId: isAdjustment ? direction === client_1.AdjustmentDirection.DECREASE ? input.accountId : null : input.sourceAccountId ?? null,
        destinationAccountId: isAdjustment ? direction === client_1.AdjustmentDirection.INCREASE ? input.accountId : null : input.destinationAccountId ?? null,
        adjustmentDirection: direction,
        paymentMethod: input.paymentMethod ?? null,
        payee: input.payee ?? null,
        note: input.note ?? null,
        relatedTransactionId: input.relatedTransactionId ?? null
      };
    }
    function inputFromStored(t) {
      const isAdjustment = t.type === client_1.TransactionType.ADJUSTMENT;
      return {
        type: t.type,
        amountMinor: t.amountMinor,
        occurredAt: t.occurredAt,
        categoryId: t.categoryId,
        sourceAccountId: isAdjustment ? void 0 : t.sourceAccountId,
        destinationAccountId: isAdjustment ? void 0 : t.destinationAccountId,
        accountId: isAdjustment ? t.destinationAccountId ?? t.sourceAccountId : void 0,
        direction: t.adjustmentDirection ?? void 0,
        paymentMethod: t.paymentMethod,
        payee: t.payee,
        note: t.note,
        relatedTransactionId: t.relatedTransactionId
      };
    }
    function mergePatch(base, patch) {
      const merged = { ...base };
      for (const [key, value] of Object.entries(patch)) {
        if (value !== void 0) {
          merged[key] = value;
        }
      }
      return merged;
    }
    function fingerprintDraft(draft) {
      const canonical = JSON.stringify([
        draft.type,
        draft.amountMinor.toString(),
        draft.occurredAt.toISOString(),
        draft.categoryId,
        draft.sourceAccountId,
        draft.destinationAccountId,
        draft.adjustmentDirection,
        draft.paymentMethod,
        draft.payee,
        draft.note,
        draft.relatedTransactionId
      ]);
      return (0, node_crypto_1.createHash)("sha256").update(canonical).digest("hex");
    }
    function expectedCategoryType(type) {
      switch (type) {
        case client_1.TransactionType.INCOME:
          return "INCOME";
        case client_1.TransactionType.EXPENSE:
        case client_1.TransactionType.REFUND:
          return "EXPENSE";
        default:
          return null;
      }
    }
  }
});

// dist/ledger/transactions/transaction-query.js
var require_transaction_query = __commonJS({
  "dist/ledger/transactions/transaction-query.js"(exports) {
    "use strict";
    Object.defineProperty(exports, "__esModule", { value: true });
    exports.orderByFor = orderByFor;
    exports.encodeCursor = encodeCursor;
    exports.decodeCursor = decodeCursor;
    exports.afterCursor = afterCursor;
    var money_1 = require_money();
    var ledger_errors_1 = require_ledger_errors();
    function orderByFor(sort) {
      switch (sort) {
        case "NEWEST":
          return [{ occurredAt: "desc" }, { id: "desc" }];
        case "OLDEST":
          return [{ occurredAt: "asc" }, { id: "asc" }];
        case "HIGHEST_AMOUNT":
          return [{ amountMinor: "desc" }, { occurredAt: "desc" }, { id: "desc" }];
        case "LOWEST_AMOUNT":
          return [{ amountMinor: "asc" }, { occurredAt: "asc" }, { id: "asc" }];
      }
    }
    var UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
    function encodeCursor(sort, row) {
      const payload = {
        v: 1,
        s: sort,
        t: row.occurredAt.toISOString(),
        i: row.id,
        ...sort === "HIGHEST_AMOUNT" || sort === "LOWEST_AMOUNT" ? { a: row.amountMinor.toString() } : {}
      };
      return Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
    }
    function decodeCursor(cursor, sort) {
      let payload;
      try {
        payload = JSON.parse(Buffer.from(cursor, "base64url").toString("utf8"));
      } catch {
        throw ledger_errors_1.LedgerErrors.invalidCursor();
      }
      const occurredAt = typeof payload.t === "string" ? new Date(payload.t) : void 0;
      const needsAmount = sort === "HIGHEST_AMOUNT" || sort === "LOWEST_AMOUNT";
      const amount = needsAmount ? (0, money_1.parseMinorUnits)(payload.a) : 0n;
      if (payload?.v !== 1 || payload.s !== sort || typeof payload.i !== "string" || !UUID.test(payload.i) || !occurredAt || Number.isNaN(occurredAt.getTime()) || amount === void 0) {
        throw ledger_errors_1.LedgerErrors.invalidCursor();
      }
      return { id: payload.i, occurredAt, amountMinor: amount };
    }
    function afterCursor(sort, cursor) {
      const desc = sort === "NEWEST" || sort === "HIGHEST_AMOUNT";
      const cmp = desc ? "lt" : "gt";
      const byTimeThenId = [
        { occurredAt: { [cmp]: cursor.occurredAt } },
        { occurredAt: cursor.occurredAt, id: { [cmp]: cursor.id } }
      ];
      if (sort === "NEWEST" || sort === "OLDEST") {
        return { OR: byTimeThenId };
      }
      return {
        OR: [
          { amountMinor: { [cmp]: cursor.amountMinor } },
          { amountMinor: cursor.amountMinor, OR: byTimeThenId }
        ]
      };
    }
  }
});

// dist/ledger/transactions/transactions.service.js
var require_transactions_service = __commonJS({
  "dist/ledger/transactions/transactions.service.js"(exports) {
    "use strict";
    var __decorate = exports && exports.__decorate || function(decorators, target, key, desc) {
      var c = arguments.length, r = c < 3 ? target : desc === null ? desc = Object.getOwnPropertyDescriptor(target, key) : desc, d;
      if (typeof Reflect === "object" && typeof Reflect.decorate === "function") r = Reflect.decorate(decorators, target, key, desc);
      else for (var i = decorators.length - 1; i >= 0; i--) if (d = decorators[i]) r = (c < 3 ? d(r) : c > 3 ? d(target, key, r) : d(target, key)) || r;
      return c > 3 && r && Object.defineProperty(target, key, r), r;
    };
    var __metadata = exports && exports.__metadata || function(k, v) {
      if (typeof Reflect === "object" && typeof Reflect.metadata === "function") return Reflect.metadata(k, v);
    };
    Object.defineProperty(exports, "__esModule", { value: true });
    exports.TransactionsService = void 0;
    var common_1 = __require("@nestjs/common");
    var client_1 = __require("@prisma/client");
    var prisma_service_1 = require_prisma_service();
    var local_calendar_1 = require_local_calendar();
    var date_range_1 = require_date_range();
    var ledger_errors_1 = require_ledger_errors();
    var transaction_rules_1 = require_transaction_rules();
    var transaction_query_1 = require_transaction_query();
    var transaction_serializer_1 = require_transaction_serializer();
    var EARLIEST_OCCURRED_AT = /* @__PURE__ */ new Date("2000-01-01T00:00:00Z");
    var MAX_FUTURE_MS = 24 * 60 * 60 * 1e3;
    var DEFAULT_PAGE_SIZE = 25;
    var RECENT_MAX_ITEMS = 300;
    function parseOccurredAt(value, now = /* @__PURE__ */ new Date()) {
      if (value === void 0)
        return void 0;
      const date = new Date(value);
      if (Number.isNaN(date.getTime()) || date < EARLIEST_OCCURRED_AT || date.getTime() > now.getTime() + MAX_FUTURE_MS) {
        throw new common_1.BadRequestException({
          errorCode: "INVALID_OCCURRED_AT",
          message: "occurredAt must be a real date between 2000-01-01 and tomorrow."
        });
      }
      return date;
    }
    function isClientIdConflict(err) {
      if (!(err instanceof client_1.Prisma.PrismaClientKnownRequestError) || err.code !== "P2002") {
        return false;
      }
      const target = err.meta?.target;
      const text = Array.isArray(target) ? target.join(",") : typeof target === "string" ? target : "";
      return text.includes("clientTransactionId");
    }
    var TransactionsService = class TransactionsService {
      prisma;
      constructor(prisma) {
        this.prisma = prisma;
      }
      async create(userId, dto) {
        const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
        let categoryId = dto.categoryId && UUID_REGEX.test(dto.categoryId) ? dto.categoryId : void 0;
        if (!categoryId && dto.category) {
          const expectedType = (0, transaction_rules_1.expectedCategoryType)(dto.type);
          const match = await this.prisma.category.findFirst({
            where: {
              name: { equals: dto.category.trim(), mode: "insensitive" },
              ...expectedType ? { type: expectedType } : {},
              OR: [{ isSystem: true }, { userId }]
            }
          });
          if (match) {
            categoryId = match.id;
          } else if (expectedType) {
            const fallback = await this.prisma.category.findFirst({
              where: {
                type: expectedType,
                OR: [{ isSystem: true }, { userId }]
              },
              orderBy: { isSystem: "desc" }
            });
            if (fallback)
              categoryId = fallback.id;
          }
        }
        let sourceAccountId = dto.sourceAccountId ?? (dto.type === client_1.TransactionType.EXPENSE || dto.type === client_1.TransactionType.TRANSFER ? dto.accountId : void 0);
        let destinationAccountId = dto.destinationAccountId ?? (dto.type === client_1.TransactionType.INCOME || dto.type === client_1.TransactionType.REFUND ? dto.accountId : dto.type === client_1.TransactionType.TRANSFER ? dto.destinationAccountId : void 0);
        if (sourceAccountId && !UUID_REGEX.test(sourceAccountId)) {
          const defaultAcc = await this.prisma.account.findFirst({
            where: { userId, isDefault: true }
          }) ?? await this.prisma.account.findFirst({ where: { userId } });
          sourceAccountId = defaultAcc?.id;
        }
        if (destinationAccountId && !UUID_REGEX.test(destinationAccountId)) {
          const defaultAcc = await this.prisma.account.findFirst({
            where: { userId, isDefault: true }
          }) ?? await this.prisma.account.findFirst({ where: { userId } });
          destinationAccountId = defaultAcc?.id;
        }
        const draft = (0, transaction_rules_1.buildDraft)({
          type: dto.type,
          amountMinor: dto.amountMinor ?? (dto.amount !== void 0 ? BigInt(Math.round(Number(dto.amount) * 100)) : void 0),
          occurredAt: parseOccurredAt(dto.occurredAt ?? dto.incurredAt),
          categoryId,
          sourceAccountId,
          destinationAccountId,
          accountId: dto.type === client_1.TransactionType.ADJUSTMENT ? dto.accountId : void 0,
          direction: dto.direction ?? dto.adjustmentDirection,
          paymentMethod: dto.paymentMethod,
          payee: dto.payee ?? dto.merchant,
          note: dto.note ?? dto.reason ?? dto.notes,
          relatedTransactionId: dto.relatedTransactionId ?? dto.originalTransactionId
        });
        const fingerprint = (0, transaction_rules_1.fingerprintDraft)(draft);
        const prior = await this.findByClientId(userId, dto.clientTransactionId);
        if (prior)
          return this.replay(prior, fingerprint);
        try {
          const created = await this.prisma.$transaction(async (tx) => {
            const resolved = await this.resolveReferences(tx, userId, draft, null);
            return tx.transaction.create({
              data: {
                userId,
                ...draft,
                categoryId: resolved.categoryId,
                currency: resolved.currency,
                clientTransactionId: dto.clientTransactionId,
                requestFingerprint: fingerprint
              },
              include: transaction_serializer_1.TRANSACTION_INCLUDE
            });
          });
          return { transaction: (0, transaction_serializer_1.serializeTransaction)(created), replayed: false };
        } catch (err) {
          if (isClientIdConflict(err)) {
            const winner = await this.findByClientId(userId, dto.clientTransactionId);
            if (winner)
              return this.replay(winner, fingerprint);
          }
          throw err;
        }
      }
      async findByClientId(userId, clientTransactionId) {
        return this.prisma.transaction.findUnique({
          where: { userId_clientTransactionId: { userId, clientTransactionId } },
          include: transaction_serializer_1.TRANSACTION_INCLUDE
        });
      }
      replay(existing, fingerprint) {
        if (existing.requestFingerprint !== fingerprint) {
          throw ledger_errors_1.LedgerErrors.idempotencyKeyReused();
        }
        return { transaction: (0, transaction_serializer_1.serializeTransaction)(existing), replayed: true };
      }
      async get(userId, id) {
        const t = await this.prisma.transaction.findFirst({
          where: { id, userId },
          include: transaction_serializer_1.TRANSACTION_INCLUDE
        });
        if (!t)
          throw ledger_errors_1.LedgerErrors.transactionNotFound();
        return (0, transaction_serializer_1.serializeTransaction)(t);
      }
      async list(userId, timezone, q) {
        const sort = q.sort ?? "NEWEST";
        const limit = q.limit ?? DEFAULT_PAGE_SIZE;
        if (q.minAmount !== void 0 && q.maxAmount !== void 0 && q.minAmount > q.maxAmount) {
          throw new common_1.BadRequestException({
            errorCode: "VALIDATION_ERROR",
            message: "minAmount must not exceed maxAmount."
          });
        }
        const range = (0, date_range_1.resolveOpenRange)(q, timezone);
        const and = [];
        if (range.startUtc || range.endUtc) {
          and.push({
            occurredAt: {
              ...range.startUtc ? { gte: range.startUtc } : {},
              ...range.endUtc ? { lt: range.endUtc } : {}
            }
          });
        }
        if (q.type?.length)
          and.push({ type: { in: q.type } });
        if (q.categoryIds?.length)
          and.push({ categoryId: { in: q.categoryIds } });
        if (q.accountIds?.length) {
          and.push({
            OR: [
              { sourceAccountId: { in: q.accountIds } },
              { destinationAccountId: { in: q.accountIds } }
            ]
          });
        }
        if (q.paymentMethods?.length)
          and.push({ paymentMethod: { in: q.paymentMethods } });
        if (q.minAmount !== void 0 || q.maxAmount !== void 0) {
          and.push({
            amountMinor: {
              ...q.minAmount !== void 0 ? { gte: q.minAmount } : {},
              ...q.maxAmount !== void 0 ? { lte: q.maxAmount } : {}
            }
          });
        }
        if (q.search) {
          const match = { contains: q.search, mode: "insensitive" };
          and.push({
            OR: [{ payee: match }, { note: match }, { category: { name: match } }]
          });
        }
        if (q.cursor)
          and.push((0, transaction_query_1.afterCursor)(sort, (0, transaction_query_1.decodeCursor)(q.cursor, sort)));
        const rows = await this.prisma.transaction.findMany({
          where: { userId, deletedAt: null, AND: and },
          orderBy: (0, transaction_query_1.orderByFor)(sort),
          take: limit + 1,
          include: transaction_serializer_1.TRANSACTION_INCLUDE
        });
        const hasMore = rows.length > limit;
        const page = hasMore ? rows.slice(0, limit) : rows;
        const last = page[page.length - 1];
        return {
          items: page.map(transaction_serializer_1.serializeTransaction),
          nextCursor: hasMore && last ? (0, transaction_query_1.encodeCursor)(sort, last) : null,
          hasMore
        };
      }
      async recent(userId, timezone, now = /* @__PURE__ */ new Date()) {
        const today = (0, local_calendar_1.localDateOf)(now, timezone);
        const { startUtc, endUtc } = (0, local_calendar_1.toUtcRange)((0, local_calendar_1.resolvePeriod)("LAST_3_DAYS", today), timezone);
        const rows = await this.prisma.transaction.findMany({
          where: {
            userId,
            deletedAt: null,
            occurredAt: { gte: startUtc, lt: endUtc }
          },
          orderBy: (0, transaction_query_1.orderByFor)("NEWEST"),
          take: RECENT_MAX_ITEMS + 1,
          include: transaction_serializer_1.TRANSACTION_INCLUDE
        });
        const truncated = rows.length > RECENT_MAX_ITEMS;
        const labels = ["TODAY", "YESTERDAY", "TWO_DAYS_AGO"];
        const days = labels.map((label, i) => ({
          date: (0, local_calendar_1.formatLocalDate)((0, local_calendar_1.addDays)(today, -i)),
          label,
          items: []
        }));
        const byDate = new Map(days.map((d) => [d.date, d]));
        for (const row of rows.slice(0, RECENT_MAX_ITEMS)) {
          byDate.get((0, local_calendar_1.formatLocalDate)((0, local_calendar_1.localDateOf)(row.occurredAt, timezone)))?.items.push((0, transaction_serializer_1.serializeTransaction)(row));
        }
        return { timezone, days, truncated };
      }
      async update(userId, id, dto) {
        const updated = await this.prisma.$transaction(async (tx) => {
          await this.lockRow(tx, userId, id);
          const current = await this.findOwned(tx, userId, id);
          if (current.deletedAt)
            throw ledger_errors_1.LedgerErrors.transactionDeleted();
          const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
          let categoryId = dto.categoryId && UUID_REGEX.test(dto.categoryId) ? dto.categoryId : void 0;
          if (!categoryId && dto.category && typeof dto.category === "string") {
            const expectedType = (0, transaction_rules_1.expectedCategoryType)(current.type);
            const match = await this.prisma.category.findFirst({
              where: {
                name: { equals: dto.category.trim(), mode: "insensitive" },
                ...expectedType ? { type: expectedType } : {},
                OR: [{ isSystem: true }, { userId }]
              }
            });
            if (match)
              categoryId = match.id;
          }
          let sourceAccountId = dto.sourceAccountId ?? (current.type === client_1.TransactionType.EXPENSE || current.type === client_1.TransactionType.TRANSFER ? dto.accountId : void 0);
          let destinationAccountId = dto.destinationAccountId ?? (current.type === client_1.TransactionType.INCOME || current.type === client_1.TransactionType.REFUND ? dto.accountId : current.type === client_1.TransactionType.TRANSFER ? dto.destinationAccountId : void 0);
          if (sourceAccountId && !UUID_REGEX.test(sourceAccountId)) {
            const defaultAcc = await this.prisma.account.findFirst({
              where: { userId, isDefault: true }
            }) ?? await this.prisma.account.findFirst({ where: { userId } });
            sourceAccountId = defaultAcc?.id;
          }
          if (destinationAccountId && !UUID_REGEX.test(destinationAccountId)) {
            const defaultAcc = await this.prisma.account.findFirst({
              where: { userId, isDefault: true }
            }) ?? await this.prisma.account.findFirst({ where: { userId } });
            destinationAccountId = defaultAcc?.id;
          }
          const draft = (0, transaction_rules_1.buildDraft)((0, transaction_rules_1.mergePatch)((0, transaction_rules_1.inputFromStored)(current), {
            amountMinor: dto.amountMinor ?? (dto.amount !== void 0 ? BigInt(Math.round(Number(dto.amount) * 100)) : void 0),
            occurredAt: parseOccurredAt(dto.occurredAt ?? dto.incurredAt),
            categoryId,
            sourceAccountId,
            destinationAccountId,
            accountId: current.type === client_1.TransactionType.ADJUSTMENT ? dto.accountId : void 0,
            direction: dto.direction ?? dto.adjustmentDirection,
            paymentMethod: dto.paymentMethod,
            payee: dto.payee ?? dto.merchant,
            note: dto.note !== void 0 ? dto.note : dto.reason ?? dto.notes,
            relatedTransactionId: dto.relatedTransactionId ?? dto.originalTransactionId
          }));
          const resolved = await this.resolveReferences(tx, userId, draft, current);
          if (current.type === client_1.TransactionType.EXPENSE && draft.amountMinor < current.amountMinor) {
            const refunded = await this.refundedAgainst(tx, current.id);
            if (draft.amountMinor < refunded)
              throw ledger_errors_1.LedgerErrors.amountBelowRefunded(refunded);
          }
          return tx.transaction.update({
            where: { id: current.id },
            data: {
              amountMinor: draft.amountMinor,
              occurredAt: draft.occurredAt,
              categoryId: resolved.categoryId,
              sourceAccountId: draft.sourceAccountId,
              destinationAccountId: draft.destinationAccountId,
              adjustmentDirection: draft.adjustmentDirection,
              paymentMethod: draft.paymentMethod,
              payee: draft.payee,
              note: draft.note,
              relatedTransactionId: draft.relatedTransactionId,
              currency: resolved.currency
            },
            include: transaction_serializer_1.TRANSACTION_INCLUDE
          });
        });
        return (0, transaction_serializer_1.serializeTransaction)(updated);
      }
      async remove(userId, id) {
        const result = await this.prisma.$transaction(async (tx) => {
          await this.lockRow(tx, userId, id);
          const current = await this.findOwned(tx, userId, id);
          if (current.deletedAt)
            return current;
          if (current.type === client_1.TransactionType.EXPENSE && await this.refundedAgainst(tx, current.id) > 0n) {
            throw ledger_errors_1.LedgerErrors.transactionHasRefunds();
          }
          return tx.transaction.update({
            where: { id: current.id },
            data: { deletedAt: /* @__PURE__ */ new Date() }
          });
        });
        return this.get(userId, result.id);
      }
      async restore(userId, id) {
        await this.prisma.$transaction(async (tx) => {
          await this.lockRow(tx, userId, id);
          const current = await this.findOwned(tx, userId, id);
          if (!current.deletedAt)
            return;
          if (current.type === client_1.TransactionType.REFUND && current.relatedTransactionId) {
            const original = await this.lockedOriginalExpense(tx, userId, current.relatedTransactionId);
            if (original.deletedAt) {
              throw ledger_errors_1.LedgerErrors.invalidRelatedTransaction("Restore the original expense before restoring its refund.");
            }
            const refunded = await this.refundedAgainst(tx, original.id);
            const remaining = original.amountMinor - refunded;
            if (current.amountMinor > remaining)
              throw ledger_errors_1.LedgerErrors.refundExceedsOriginal(remaining);
          }
          await tx.transaction.update({
            where: { id: current.id },
            data: { deletedAt: null }
          });
        });
        return this.get(userId, id);
      }
      async findOwned(tx, userId, id) {
        const t = await tx.transaction.findFirst({ where: { id, userId } });
        if (!t)
          throw ledger_errors_1.LedgerErrors.transactionNotFound();
        return t;
      }
      async lockRow(tx, userId, id) {
        await tx.$queryRaw`SELECT 1 FROM "Transaction" WHERE "id" = ${id}::uuid AND "userId" = ${userId}::uuid FOR UPDATE`;
      }
      async refundedAgainst(tx, expenseId, excludeId) {
        const agg = await tx.transaction.aggregate({
          where: {
            relatedTransactionId: expenseId,
            type: client_1.TransactionType.REFUND,
            deletedAt: null,
            ...excludeId ? { id: { not: excludeId } } : {}
          },
          _sum: { amountMinor: true }
        });
        return agg._sum.amountMinor ?? 0n;
      }
      async lockedOriginalExpense(tx, userId, relatedId) {
        await this.lockRow(tx, userId, relatedId);
        const original = await tx.transaction.findFirst({
          where: { id: relatedId, userId }
        });
        if (!original)
          throw ledger_errors_1.LedgerErrors.relatedTransactionNotFound();
        return original;
      }
      async resolveReferences(tx, userId, draft, current) {
        const accountIds = [
          draft.sourceAccountId,
          draft.destinationAccountId
        ].filter((v) => v !== null);
        const currentAccountIds = new Set([current?.sourceAccountId, current?.destinationAccountId].filter(Boolean));
        const accounts = await tx.account.findMany({
          where: { userId, id: { in: accountIds } }
        });
        if (accounts.length !== new Set(accountIds).size)
          throw ledger_errors_1.LedgerErrors.accountNotFound();
        for (const a of accounts) {
          if (a.isArchived && !currentAccountIds.has(a.id))
            throw ledger_errors_1.LedgerErrors.accountArchived();
        }
        const currencies = new Set(accounts.map((a) => a.currency));
        if (currencies.size !== 1)
          throw ledger_errors_1.LedgerErrors.currencyMismatch();
        const [currency] = currencies;
        let categoryId = draft.categoryId;
        if (draft.type === client_1.TransactionType.REFUND && draft.relatedTransactionId) {
          if (draft.relatedTransactionId === current?.id) {
            throw ledger_errors_1.LedgerErrors.invalidRelatedTransaction("A refund cannot refer to itself.");
          }
          const original = await this.lockedOriginalExpense(tx, userId, draft.relatedTransactionId);
          if (original.type !== client_1.TransactionType.EXPENSE) {
            throw ledger_errors_1.LedgerErrors.invalidRelatedTransaction("Only an EXPENSE can be refunded.");
          }
          if (original.deletedAt) {
            throw ledger_errors_1.LedgerErrors.invalidRelatedTransaction("The original expense has been deleted.");
          }
          if (original.currency !== currency)
            throw ledger_errors_1.LedgerErrors.currencyMismatch();
          const refunded = await this.refundedAgainst(tx, original.id, current?.id);
          const remaining = original.amountMinor - refunded;
          if (draft.amountMinor > remaining)
            throw ledger_errors_1.LedgerErrors.refundExceedsOriginal(remaining);
          categoryId = categoryId ?? original.categoryId;
        }
        if (categoryId) {
          const category = await tx.category.findFirst({
            where: { id: categoryId, OR: [{ isSystem: true }, { userId }] }
          });
          if (!category)
            throw ledger_errors_1.LedgerErrors.categoryNotFound();
          if (category.isArchived && category.id !== current?.categoryId) {
            throw ledger_errors_1.LedgerErrors.categoryArchived();
          }
          const expected = (0, transaction_rules_1.expectedCategoryType)(draft.type);
          if (expected && category.type !== expected) {
            throw ledger_errors_1.LedgerErrors.categoryTypeMismatch(expected);
          }
        }
        return { currency, categoryId };
      }
    };
    exports.TransactionsService = TransactionsService;
    exports.TransactionsService = TransactionsService = __decorate([
      (0, common_1.Injectable)(),
      __metadata("design:paramtypes", [prisma_service_1.PrismaService])
    ], TransactionsService);
  }
});

// dist/ledger/transactions/transactions.controller.js
var require_transactions_controller = __commonJS({
  "dist/ledger/transactions/transactions.controller.js"(exports) {
    "use strict";
    var __decorate = exports && exports.__decorate || function(decorators, target, key, desc) {
      var c = arguments.length, r = c < 3 ? target : desc === null ? desc = Object.getOwnPropertyDescriptor(target, key) : desc, d;
      if (typeof Reflect === "object" && typeof Reflect.decorate === "function") r = Reflect.decorate(decorators, target, key, desc);
      else for (var i = decorators.length - 1; i >= 0; i--) if (d = decorators[i]) r = (c < 3 ? d(r) : c > 3 ? d(target, key, r) : d(target, key)) || r;
      return c > 3 && r && Object.defineProperty(target, key, r), r;
    };
    var __metadata = exports && exports.__metadata || function(k, v) {
      if (typeof Reflect === "object" && typeof Reflect.metadata === "function") return Reflect.metadata(k, v);
    };
    var __param = exports && exports.__param || function(paramIndex, decorator) {
      return function(target, key) {
        decorator(target, key, paramIndex);
      };
    };
    Object.defineProperty(exports, "__esModule", { value: true });
    exports.TransactionsController = void 0;
    var common_1 = __require("@nestjs/common");
    var swagger_1 = __require("@nestjs/swagger");
    var throttler_1 = __require("@nestjs/throttler");
    var current_user_decorator_1 = require_current_user_decorator();
    var jwt_auth_guard_1 = require_jwt_auth_guard();
    var throttle_1 = require_throttle();
    var transactions_dto_1 = require_transactions_dto();
    var transactions_service_1 = require_transactions_service();
    var TransactionsController = class TransactionsController {
      transactions;
      constructor(transactions) {
        this.transactions = transactions;
      }
      async create(user, dto, res) {
        const result = await this.transactions.create(user.userId, dto);
        res.status(result.replayed ? common_1.HttpStatus.OK : common_1.HttpStatus.CREATED);
        return {
          transaction: result.transaction,
          idempotentReplay: result.replayed
        };
      }
      async list(user, query) {
        return this.transactions.list(user.userId, user.timezone, query);
      }
      async recent(user) {
        return this.transactions.recent(user.userId, user.timezone);
      }
      async get(user, id) {
        return { transaction: await this.transactions.get(user.userId, id) };
      }
      async update(user, id, dto) {
        return {
          transaction: await this.transactions.update(user.userId, id, dto)
        };
      }
      async remove(user, id) {
        return { transaction: await this.transactions.remove(user.userId, id) };
      }
      async restore(user, id) {
        return { transaction: await this.transactions.restore(user.userId, id) };
      }
    };
    exports.TransactionsController = TransactionsController;
    __decorate([
      (0, common_1.Post)(),
      (0, throttler_1.Throttle)(throttle_1.WRITE_THROTTLE),
      (0, swagger_1.ApiOperation)({
        summary: "Record an INCOME, EXPENSE, TRANSFER, REFUND or ADJUSTMENT (idempotent)"
      }),
      (0, swagger_1.ApiResponse)({ status: 201, description: "Created." }),
      (0, swagger_1.ApiResponse)({
        status: 200,
        description: "Replay of an already-recorded clientTransactionId."
      }),
      (0, swagger_1.ApiResponse)({
        status: 409,
        description: "clientTransactionId reused with different content."
      }),
      __param(0, (0, current_user_decorator_1.CurrentUser)()),
      __param(1, (0, common_1.Body)()),
      __param(2, (0, common_1.Res)({ passthrough: true })),
      __metadata("design:type", Function),
      __metadata("design:paramtypes", [Object, transactions_dto_1.CreateTransactionDto, Object]),
      __metadata("design:returntype", Promise)
    ], TransactionsController.prototype, "create", null);
    __decorate([
      (0, common_1.Get)(),
      (0, swagger_1.ApiOperation)({
        summary: "History with filters, search and cursor pagination"
      }),
      __param(0, (0, current_user_decorator_1.CurrentUser)()),
      __param(1, (0, common_1.Query)()),
      __metadata("design:type", Function),
      __metadata("design:paramtypes", [Object, transactions_dto_1.ListTransactionsQueryDto]),
      __metadata("design:returntype", Promise)
    ], TransactionsController.prototype, "list", null);
    __decorate([
      (0, common_1.Get)("recent"),
      (0, swagger_1.ApiOperation)({
        summary: "Today, yesterday and the day before, in your timezone"
      }),
      __param(0, (0, current_user_decorator_1.CurrentUser)()),
      __metadata("design:type", Function),
      __metadata("design:paramtypes", [Object]),
      __metadata("design:returntype", Promise)
    ], TransactionsController.prototype, "recent", null);
    __decorate([
      (0, common_1.Get)(":id"),
      (0, swagger_1.ApiOperation)({
        summary: "One transaction (including soft-deleted ones, for Undo)"
      }),
      __param(0, (0, current_user_decorator_1.CurrentUser)()),
      __param(1, (0, common_1.Param)("id", new common_1.ParseUUIDPipe())),
      __metadata("design:type", Function),
      __metadata("design:paramtypes", [Object, String]),
      __metadata("design:returntype", Promise)
    ], TransactionsController.prototype, "get", null);
    __decorate([
      (0, common_1.Patch)(":id"),
      (0, throttler_1.Throttle)(throttle_1.WRITE_THROTTLE),
      (0, swagger_1.ApiOperation)({ summary: "Edit a transaction (type is immutable)" }),
      __param(0, (0, current_user_decorator_1.CurrentUser)()),
      __param(1, (0, common_1.Param)("id", new common_1.ParseUUIDPipe())),
      __param(2, (0, common_1.Body)()),
      __metadata("design:type", Function),
      __metadata("design:paramtypes", [Object, String, transactions_dto_1.UpdateTransactionDto]),
      __metadata("design:returntype", Promise)
    ], TransactionsController.prototype, "update", null);
    __decorate([
      (0, common_1.Delete)(":id"),
      (0, throttler_1.Throttle)(throttle_1.WRITE_THROTTLE),
      (0, swagger_1.ApiOperation)({ summary: "Soft-delete (restorable)" }),
      __param(0, (0, current_user_decorator_1.CurrentUser)()),
      __param(1, (0, common_1.Param)("id", new common_1.ParseUUIDPipe())),
      __metadata("design:type", Function),
      __metadata("design:paramtypes", [Object, String]),
      __metadata("design:returntype", Promise)
    ], TransactionsController.prototype, "remove", null);
    __decorate([
      (0, common_1.Post)(":id/restore"),
      (0, common_1.HttpCode)(common_1.HttpStatus.OK),
      (0, throttler_1.Throttle)(throttle_1.WRITE_THROTTLE),
      (0, swagger_1.ApiOperation)({ summary: "Undo a soft delete" }),
      __param(0, (0, current_user_decorator_1.CurrentUser)()),
      __param(1, (0, common_1.Param)("id", new common_1.ParseUUIDPipe())),
      __metadata("design:type", Function),
      __metadata("design:paramtypes", [Object, String]),
      __metadata("design:returntype", Promise)
    ], TransactionsController.prototype, "restore", null);
    exports.TransactionsController = TransactionsController = __decorate([
      (0, swagger_1.ApiTags)("Transactions"),
      (0, swagger_1.ApiBearerAuth)(),
      (0, common_1.UseGuards)(jwt_auth_guard_1.JwtAuthGuard),
      (0, common_1.Controller)("transactions"),
      __metadata("design:paramtypes", [transactions_service_1.TransactionsService])
    ], TransactionsController);
  }
});

// dist/ledger/ledger.module.js
var require_ledger_module = __commonJS({
  "dist/ledger/ledger.module.js"(exports) {
    "use strict";
    var __decorate = exports && exports.__decorate || function(decorators, target, key, desc) {
      var c = arguments.length, r = c < 3 ? target : desc === null ? desc = Object.getOwnPropertyDescriptor(target, key) : desc, d;
      if (typeof Reflect === "object" && typeof Reflect.decorate === "function") r = Reflect.decorate(decorators, target, key, desc);
      else for (var i = decorators.length - 1; i >= 0; i--) if (d = decorators[i]) r = (c < 3 ? d(r) : c > 3 ? d(target, key, r) : d(target, key)) || r;
      return c > 3 && r && Object.defineProperty(target, key, r), r;
    };
    Object.defineProperty(exports, "__esModule", { value: true });
    exports.LedgerModule = void 0;
    var common_1 = __require("@nestjs/common");
    var accounts_controller_1 = require_accounts_controller();
    var accounts_service_1 = require_accounts_service();
    var analytics_controller_1 = require_analytics_controller();
    var analytics_service_1 = require_analytics_service();
    var categories_controller_1 = require_categories_controller();
    var categories_service_1 = require_categories_service();
    var transactions_controller_1 = require_transactions_controller();
    var transactions_service_1 = require_transactions_service();
    var LedgerModule = class LedgerModule {
    };
    exports.LedgerModule = LedgerModule;
    exports.LedgerModule = LedgerModule = __decorate([
      (0, common_1.Module)({
        controllers: [
          accounts_controller_1.AccountsController,
          categories_controller_1.CategoriesController,
          transactions_controller_1.TransactionsController,
          analytics_controller_1.AnalyticsController
        ],
        providers: [
          accounts_service_1.AccountsService,
          categories_service_1.CategoriesService,
          transactions_service_1.TransactionsService,
          analytics_service_1.AnalyticsService
        ]
      })
    ], LedgerModule);
  }
});

// dist/prisma/prisma.module.js
var require_prisma_module = __commonJS({
  "dist/prisma/prisma.module.js"(exports) {
    "use strict";
    var __decorate = exports && exports.__decorate || function(decorators, target, key, desc) {
      var c = arguments.length, r = c < 3 ? target : desc === null ? desc = Object.getOwnPropertyDescriptor(target, key) : desc, d;
      if (typeof Reflect === "object" && typeof Reflect.decorate === "function") r = Reflect.decorate(decorators, target, key, desc);
      else for (var i = decorators.length - 1; i >= 0; i--) if (d = decorators[i]) r = (c < 3 ? d(r) : c > 3 ? d(target, key, r) : d(target, key)) || r;
      return c > 3 && r && Object.defineProperty(target, key, r), r;
    };
    Object.defineProperty(exports, "__esModule", { value: true });
    exports.PrismaModule = void 0;
    var common_1 = __require("@nestjs/common");
    var prisma_service_1 = require_prisma_service();
    var PrismaModule = class PrismaModule {
    };
    exports.PrismaModule = PrismaModule;
    exports.PrismaModule = PrismaModule = __decorate([
      (0, common_1.Global)(),
      (0, common_1.Module)({
        providers: [prisma_service_1.PrismaService],
        exports: [prisma_service_1.PrismaService]
      })
    ], PrismaModule);
  }
});

// dist/app.module.js
var require_app_module = __commonJS({
  "dist/app.module.js"(exports) {
    "use strict";
    var __decorate = exports && exports.__decorate || function(decorators, target, key, desc) {
      var c = arguments.length, r = c < 3 ? target : desc === null ? desc = Object.getOwnPropertyDescriptor(target, key) : desc, d;
      if (typeof Reflect === "object" && typeof Reflect.decorate === "function") r = Reflect.decorate(decorators, target, key, desc);
      else for (var i = decorators.length - 1; i >= 0; i--) if (d = decorators[i]) r = (c < 3 ? d(r) : c > 3 ? d(target, key, r) : d(target, key)) || r;
      return c > 3 && r && Object.defineProperty(target, key, r), r;
    };
    Object.defineProperty(exports, "__esModule", { value: true });
    exports.AppModule = void 0;
    var common_1 = __require("@nestjs/common");
    var config_1 = __require("@nestjs/config");
    var core_1 = __require("@nestjs/core");
    var throttler_1 = __require("@nestjs/throttler");
    var app_controller_1 = require_app_controller();
    var app_service_1 = require_app_service();
    var auth_module_1 = require_auth_module();
    var cache_module_1 = require_cache_module();
    var ip_throttler_guard_1 = require_ip_throttler_guard();
    var env_validation_1 = require_env_validation();
    var email_module_1 = require_email_module();
    var groups_module_1 = require_groups_module();
    var ledger_module_1 = require_ledger_module();
    var prisma_module_1 = require_prisma_module();
    var AppModule = class AppModule {
    };
    exports.AppModule = AppModule;
    exports.AppModule = AppModule = __decorate([
      (0, common_1.Module)({
        imports: [
          config_1.ConfigModule.forRoot({
            isGlobal: true,
            envFilePath: process.env.NODE_ENV === "production" ? [".env.production", ".env"] : process.env.NODE_ENV === "test" ? [".env.local", ".env.test", ".env"] : [".env.local", ".env.development", ".env"],
            override: process.env.NODE_ENV !== "production" && process.env.NODE_ENV !== "test",
            validate: env_validation_1.validateEnvironment
          }),
          throttler_1.ThrottlerModule.forRoot([
            {
              name: "default",
              ttl: 6e4,
              limit: 60
            }
          ]),
          prisma_module_1.PrismaModule,
          cache_module_1.CacheModule,
          email_module_1.EmailModule,
          auth_module_1.AuthModule,
          groups_module_1.GroupsModule,
          ledger_module_1.LedgerModule
        ],
        controllers: [app_controller_1.AppController],
        providers: [
          app_service_1.AppService,
          {
            provide: core_1.APP_GUARD,
            useClass: ip_throttler_guard_1.IpAwareThrottlerGuard
          }
        ]
      })
    ], AppModule);
  }
});

// dist/common/filters/all-exceptions.filter.js
var require_all_exceptions_filter = __commonJS({
  "dist/common/filters/all-exceptions.filter.js"(exports) {
    "use strict";
    var __decorate = exports && exports.__decorate || function(decorators, target, key, desc) {
      var c = arguments.length, r = c < 3 ? target : desc === null ? desc = Object.getOwnPropertyDescriptor(target, key) : desc, d;
      if (typeof Reflect === "object" && typeof Reflect.decorate === "function") r = Reflect.decorate(decorators, target, key, desc);
      else for (var i = decorators.length - 1; i >= 0; i--) if (d = decorators[i]) r = (c < 3 ? d(r) : c > 3 ? d(target, key, r) : d(target, key)) || r;
      return c > 3 && r && Object.defineProperty(target, key, r), r;
    };
    var AllExceptionsFilter_1;
    Object.defineProperty(exports, "__esModule", { value: true });
    exports.AllExceptionsFilter = void 0;
    var common_1 = __require("@nestjs/common");
    var client_1 = __require("@prisma/client");
    var prisma_service_1 = require_prisma_service();
    function mapPrismaError(exception) {
      if (exception instanceof client_1.Prisma.PrismaClientInitializationError || exception instanceof client_1.Prisma.PrismaClientRustPanicError) {
        return {
          status: common_1.HttpStatus.SERVICE_UNAVAILABLE,
          errorCode: "DATABASE_UNAVAILABLE",
          message: "The service is temporarily unable to reach its database. Please try again shortly.",
          logHint: (0, prisma_service_1.summarizeConnectionFailure)(exception.message)
        };
      }
      if (exception instanceof client_1.Prisma.PrismaClientKnownRequestError) {
        switch (exception.code) {
          case "P2002":
            return {
              status: common_1.HttpStatus.CONFLICT,
              errorCode: "CONFLICT",
              message: "A record with these details already exists."
            };
          case "P2025":
          case "P2001":
            return {
              status: common_1.HttpStatus.NOT_FOUND,
              errorCode: "NOT_FOUND",
              message: "The requested record was not found."
            };
          case "P2003":
            return {
              status: common_1.HttpStatus.BAD_REQUEST,
              errorCode: "VALIDATION_ERROR",
              message: "The request references a record that does not exist."
            };
          case "P1001":
          case "P1002":
          case "P1008":
          case "P1010":
          case "P2021":
          case "P2022":
            return {
              status: common_1.HttpStatus.SERVICE_UNAVAILABLE,
              errorCode: "DATABASE_UNAVAILABLE",
              message: "The service is temporarily unable to reach its database. Please try again shortly.",
              logHint: (0, prisma_service_1.summarizeConnectionFailure)(exception.message)
            };
          default:
            return void 0;
        }
      }
      if (exception instanceof client_1.Prisma.PrismaClientValidationError) {
        return {
          status: common_1.HttpStatus.BAD_REQUEST,
          errorCode: "VALIDATION_ERROR",
          message: "The request could not be processed as submitted."
        };
      }
      return void 0;
    }
    var AllExceptionsFilter = AllExceptionsFilter_1 = class AllExceptionsFilter {
      logger = new common_1.Logger(AllExceptionsFilter_1.name);
      catch(exception, host) {
        const ctx = host.switchToHttp();
        const response = ctx.getResponse();
        const request = ctx.getRequest();
        let status = common_1.HttpStatus.INTERNAL_SERVER_ERROR;
        let errorCode = "INTERNAL_SERVER_ERROR";
        let message = "An unexpected error occurred.";
        let details;
        if (exception instanceof common_1.HttpException) {
          status = exception.getStatus();
          const res = exception.getResponse();
          if (typeof res === "string") {
            message = res;
          } else if (typeof res === "object" && res !== null) {
            const body = res;
            message = body.message ?? body.error ?? exception.message;
            errorCode = body.errorCode ?? this.defaultErrorCodeForStatus(status);
            if (body.details && typeof body.details === "object") {
              details = body.details;
            }
          }
          if (errorCode === "INTERNAL_SERVER_ERROR") {
            errorCode = this.defaultErrorCodeForStatus(status);
          }
        } else {
          const mapped = mapPrismaError(exception);
          const errStack = exception instanceof Error ? exception.stack : String(exception);
          if (process.env.NODE_ENV !== "test") {
            this.logger.error(`Unhandled error on ${request.method} ${request.url}: ${mapped?.logHint ?? ""}${mapped?.logHint ? "\n" : ""}${errStack}`);
          }
          if (mapped) {
            status = mapped.status;
            errorCode = mapped.errorCode;
            message = mapped.message;
          } else if (process.env.NODE_ENV !== "production" && exception instanceof Error) {
            message = exception.message;
            details = { stack: exception.stack };
          }
        }
        response.status(status).json({
          success: false,
          statusCode: status,
          errorCode,
          error: {
            code: errorCode,
            message,
            ...details ? { details } : {}
          },
          message,
          ...details ? { details } : {},
          meta: {
            timestamp: (/* @__PURE__ */ new Date()).toISOString(),
            requestId: request?.correlationId
          },
          timestamp: (/* @__PURE__ */ new Date()).toISOString(),
          path: request.url
        });
      }
      defaultErrorCodeForStatus(status) {
        switch (status) {
          case common_1.HttpStatus.BAD_REQUEST:
            return "VALIDATION_ERROR";
          case common_1.HttpStatus.UNAUTHORIZED:
            return "UNAUTHORIZED";
          case common_1.HttpStatus.FORBIDDEN:
            return "FORBIDDEN";
          case common_1.HttpStatus.NOT_FOUND:
            return "NOT_FOUND";
          case common_1.HttpStatus.CONFLICT:
            return "CONFLICT";
          case common_1.HttpStatus.TOO_MANY_REQUESTS:
            return "RATE_LIMIT_EXCEEDED";
          default:
            return "REQUEST_FAILED";
        }
      }
    };
    exports.AllExceptionsFilter = AllExceptionsFilter;
    exports.AllExceptionsFilter = AllExceptionsFilter = AllExceptionsFilter_1 = __decorate([
      (0, common_1.Catch)()
    ], AllExceptionsFilter);
  }
});

// dist/common/interceptors/transform.interceptor.js
var require_transform_interceptor = __commonJS({
  "dist/common/interceptors/transform.interceptor.js"(exports) {
    "use strict";
    var __decorate = exports && exports.__decorate || function(decorators, target, key, desc) {
      var c = arguments.length, r = c < 3 ? target : desc === null ? desc = Object.getOwnPropertyDescriptor(target, key) : desc, d;
      if (typeof Reflect === "object" && typeof Reflect.decorate === "function") r = Reflect.decorate(decorators, target, key, desc);
      else for (var i = decorators.length - 1; i >= 0; i--) if (d = decorators[i]) r = (c < 3 ? d(r) : c > 3 ? d(target, key, r) : d(target, key)) || r;
      return c > 3 && r && Object.defineProperty(target, key, r), r;
    };
    Object.defineProperty(exports, "__esModule", { value: true });
    exports.TransformInterceptor = void 0;
    var common_1 = __require("@nestjs/common");
    var operators_1 = __require("rxjs/operators");
    var TransformInterceptor = class TransformInterceptor {
      intercept(context, next) {
        const ctx = context.switchToHttp();
        const request = ctx.getRequest();
        const path = request?.url || "";
        if (path === "/health" || path.startsWith("/health/") || path === "/" || path.includes("/docs") || path.includes("/swagger")) {
          return next.handle();
        }
        return next.handle().pipe((0, operators_1.map)((data) => {
          if (data && typeof data === "object" && "success" in data && typeof data.success === "boolean") {
            if (!data.meta) {
              data.meta = {
                timestamp: (/* @__PURE__ */ new Date()).toISOString(),
                requestId: request?.correlationId
              };
            }
            return data;
          }
          return {
            success: true,
            data: data ?? {},
            meta: {
              timestamp: (/* @__PURE__ */ new Date()).toISOString(),
              requestId: request?.correlationId
            }
          };
        }));
      }
    };
    exports.TransformInterceptor = TransformInterceptor;
    exports.TransformInterceptor = TransformInterceptor = __decorate([
      (0, common_1.Injectable)()
    ], TransformInterceptor);
  }
});

// dist/common/middleware/correlation-id.middleware.js
var require_correlation_id_middleware = __commonJS({
  "dist/common/middleware/correlation-id.middleware.js"(exports) {
    "use strict";
    var __decorate = exports && exports.__decorate || function(decorators, target, key, desc) {
      var c = arguments.length, r = c < 3 ? target : desc === null ? desc = Object.getOwnPropertyDescriptor(target, key) : desc, d;
      if (typeof Reflect === "object" && typeof Reflect.decorate === "function") r = Reflect.decorate(decorators, target, key, desc);
      else for (var i = decorators.length - 1; i >= 0; i--) if (d = decorators[i]) r = (c < 3 ? d(r) : c > 3 ? d(target, key, r) : d(target, key)) || r;
      return c > 3 && r && Object.defineProperty(target, key, r), r;
    };
    Object.defineProperty(exports, "__esModule", { value: true });
    exports.CorrelationIdMiddleware = exports.REQUEST_ID_HEADER = exports.CORRELATION_ID_HEADER = void 0;
    var common_1 = __require("@nestjs/common");
    var node_crypto_1 = __require("node:crypto");
    exports.CORRELATION_ID_HEADER = "x-correlation-id";
    exports.REQUEST_ID_HEADER = "x-request-id";
    var CorrelationIdMiddleware = class CorrelationIdMiddleware {
      use(req, res, next) {
        const rawId = req.headers[exports.CORRELATION_ID_HEADER] || req.headers[exports.REQUEST_ID_HEADER] || (0, node_crypto_1.randomUUID)();
        const correlationId = Array.isArray(rawId) ? rawId[0] : String(rawId);
        req.correlationId = correlationId;
        res.setHeader(exports.CORRELATION_ID_HEADER, correlationId);
        res.setHeader(exports.REQUEST_ID_HEADER, correlationId);
        next();
      }
    };
    exports.CorrelationIdMiddleware = CorrelationIdMiddleware;
    exports.CorrelationIdMiddleware = CorrelationIdMiddleware = __decorate([
      (0, common_1.Injectable)()
    ], CorrelationIdMiddleware);
  }
});

// dist/app.setup.js
var require_app_setup = __commonJS({
  "dist/app.setup.js"(exports) {
    "use strict";
    Object.defineProperty(exports, "__esModule", { value: true });
    exports.configureArthaApp = configureArthaApp;
    var common_1 = __require("@nestjs/common");
    var config_1 = __require("@nestjs/config");
    var swagger_1 = __require("@nestjs/swagger");
    var express_1 = __require("express");
    var all_exceptions_filter_1 = require_all_exceptions_filter();
    var ip_throttler_guard_1 = require_ip_throttler_guard();
    var transform_interceptor_1 = require_transform_interceptor();
    var correlation_id_middleware_1 = require_correlation_id_middleware();
    var MAX_REQUEST_BODY_SIZE = "100kb";
    function configureArthaApp(app) {
      const configService = app.get(config_1.ConfigService);
      const nodeEnv = configService.get("NODE_ENV", { infer: true });
      const httpAdapter = app.getHttpAdapter().getInstance();
      if (httpAdapter && typeof httpAdapter.disable === "function") {
        httpAdapter.disable("x-powered-by");
      }
      if (httpAdapter && typeof httpAdapter.set === "function") {
        httpAdapter.set("trust proxy", (0, ip_throttler_guard_1.resolveTrustedProxyHops)());
      }
      const correlationMiddleware = new correlation_id_middleware_1.CorrelationIdMiddleware();
      app.use((req, res, next) => correlationMiddleware.use(req, res, next));
      app.use((0, express_1.json)({ limit: MAX_REQUEST_BODY_SIZE }));
      app.use((0, express_1.urlencoded)({ extended: true, limit: MAX_REQUEST_BODY_SIZE }));
      app.use((_req, res, next) => {
        res.setHeader("X-Content-Type-Options", "nosniff");
        res.setHeader("X-Frame-Options", "DENY");
        res.setHeader("Referrer-Policy", "no-referrer");
        res.setHeader("Cross-Origin-Resource-Policy", "same-origin");
        res.setHeader("X-Permitted-Cross-Domain-Policies", "none");
        if (nodeEnv === "production") {
          res.setHeader("Strict-Transport-Security", "max-age=31536000; includeSubDomains");
        }
        next();
      });
      app.setGlobalPrefix("api/v1", {
        exclude: [
          { path: "/", method: common_1.RequestMethod.GET },
          { path: "/health", method: common_1.RequestMethod.GET },
          { path: "/health/live", method: common_1.RequestMethod.GET },
          { path: "/health/ready", method: common_1.RequestMethod.GET }
        ]
      });
      const corsOrigins = configService.get("CORS_ORIGINS", { infer: true });
      app.enableCors({
        origin: (requestOrigin, callback) => {
          if (!requestOrigin)
            return callback(null, true);
          if (!corsOrigins || corsOrigins.length === 0 || corsOrigins.includes(requestOrigin) || nodeEnv !== "production") {
            return callback(null, true);
          }
          return callback(new Error("Not allowed by CORS"));
        },
        methods: ["GET", "POST", "PATCH", "PUT", "DELETE", "OPTIONS"],
        allowedHeaders: ["Content-Type", "Authorization", "Accept"],
        credentials: true
      });
      app.useGlobalPipes(new common_1.ValidationPipe({
        whitelist: true,
        forbidNonWhitelisted: true,
        transform: true,
        transformOptions: { enableImplicitConversion: true },
        exceptionFactory: (errors) => {
          const messages = errors.flatMap((err) => err.constraints ? Object.values(err.constraints) : [`Invalid ${err.property}`]);
          return new common_1.BadRequestException({
            errorCode: "VALIDATION_ERROR",
            message: messages.length === 1 ? messages[0] : messages
          });
        }
      }));
      app.useGlobalFilters(new all_exceptions_filter_1.AllExceptionsFilter());
      app.useGlobalInterceptors(new transform_interceptor_1.TransformInterceptor());
      if (nodeEnv !== "production") {
        const swaggerConfig = new swagger_1.DocumentBuilder().setTitle("Artha Authentication & Financial API").setDescription("Production authentication, email OTP verification, OAuth 2.0 / OIDC, rotating refresh tokens, session management, and resource-level authorization for Artha \u2014 Know. Spend. Grow.").setVersion("1.0.0").addBearerAuth().build();
        const document = swagger_1.SwaggerModule.createDocument(app, swaggerConfig);
        swagger_1.SwaggerModule.setup("api/v1/docs", app, document);
      }
    }
  }
});

// dist/vercel.js
var require_vercel = __commonJS({
  "dist/vercel.js"(exports) {
    "use strict";
    var __importDefault = exports && exports.__importDefault || function(mod) {
      return mod && mod.__esModule ? mod : { "default": mod };
    };
    Object.defineProperty(exports, "__esModule", { value: true });
    exports.handler = handler2;
    var platform_express_1 = __require("@nestjs/platform-express");
    var core_1 = __require("@nestjs/core");
    var express_1 = __importDefault(__require("express"));
    var app_module_1 = require_app_module();
    var app_setup_1 = require_app_setup();
    var cachedExpressApp = null;
    var bootstrapPromise = null;
    async function getExpressApp() {
      if (cachedExpressApp) {
        return cachedExpressApp;
      }
      if (!bootstrapPromise) {
        bootstrapPromise = (async () => {
          const expressApp = (0, express_1.default)();
          const nestApp = await core_1.NestFactory.create(app_module_1.AppModule, new platform_express_1.ExpressAdapter(expressApp));
          (0, app_setup_1.configureArthaApp)(nestApp);
          await nestApp.init();
          cachedExpressApp = expressApp;
          return expressApp;
        })().catch((err) => {
          bootstrapPromise = null;
          throw err;
        });
      }
      return bootstrapPromise;
    }
    async function handler2(req, res) {
      const app = await getExpressApp();
      app(req, res);
    }
  }
});

// <stdin>
var import_vercel = __toESM(require_vercel());
var export_default = import_vercel.handler;
export {
  export_default as default
};
