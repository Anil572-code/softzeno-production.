import "dotenv/config";
import { NestFactory } from "@nestjs/core";
import { ValidationPipe } from "@nestjs/common";
import { json, urlencoded } from "express";
import type { NextFunction, Request, Response } from "express";
import { AppModule } from "./app.module";
import { getRuntimeEnvironment } from "./config/environment";

type BodyParserError = Error & {
  type?: string;
  status?: number;
  statusCode?: number;
};

// A single explicit LAN IP is allowed only for local development. This
// provides a narrow additional CORS origin without enabling a wildcard.
function isPrivateLanIpv4(hostname: string): boolean {
  const parts = hostname.split(".");
  if (parts.length !== 4) return false;
  const numbers = parts.map((part) => Number(part));
  if (
    numbers.some(
      (value, index) =>
        !Number.isInteger(value) ||
        value < 0 ||
        value > 255 ||
        String(value) !== parts[index],
    )
  ) {
    return false;
  }
  const [first, second] = numbers;
  return (
    first === 10 ||
    (first === 172 && second >= 16 && second <= 31) ||
    (first === 192 && second === 168)
  );
}

function isPrivateLanFrontendOrigin(origin: string): boolean {
  try {
    const parsed = new URL(origin);
    return (
      parsed.protocol === "http:" &&
      parsed.port === "3000" &&
      isPrivateLanIpv4(parsed.hostname)
    );
  } catch {
    return false;
  }
}

async function bootstrap() {
  const environment = getRuntimeEnvironment();
  const trustedLanIp = (process.env.SOFTZENO_LAN_IP || "").trim();
  if (
    trustedLanIp &&
    (environment.isPublicDeployment || !isPrivateLanIpv4(trustedLanIp))
  ) {
    throw new Error(
      "SOFTZENO_LAN_IP must be a valid private IPv4 address in local mode only.",
    );
  }
  const trustedLanOrigin = trustedLanIp
    ? `http://${trustedLanIp}:3000`
    : null;
  const privateGateway =
    process.env.SOFTZENO_PRIVATE_GATEWAY_ENABLED === "true";
  if (privateGateway && environment.isPublicDeployment) {
    throw new Error("Private gateway must never run in staging or production mode.");
  }
  const app = await NestFactory.create(AppModule, { bodyParser: false });

  app.use(
    "/floor-layouts",
    json({ limit: environment.floorLayoutBodyLimit }),
    urlencoded({
      extended: true,
      limit: environment.floorLayoutBodyLimit,
    }),
  );

  app.use(
    json({ limit: environment.defaultJsonBodyLimit }),
    urlencoded({
      extended: true,
      limit: environment.defaultJsonBodyLimit,
    }),
  );

  app.use(
    (
      error: BodyParserError,
      _req: Request,
      res: Response,
      next: NextFunction,
    ) => {
      const status = error.statusCode ?? error.status;
      if (error.type === "entity.too.large" || status === 413) {
        res.status(413).json({
          statusCode: 413,
          error: "Payload Too Large",
          message:
            "The request exceeds the configured payload limit. Reduce the request size or ask an administrator to review the route limit.",
        });
        return;
      }
      next(error);
    },
  );

  app.enableCors({
    origin(
      origin: string | undefined,
      callback: (error: Error | null, allow?: boolean) => void,
    ) {
      const isLocalMobileDevelopmentOrigin =
        !environment.isPublicDeployment &&
        (origin === "http://localhost:8081" ||
          origin === "http://127.0.0.1:8081");
      // Private-LAN browser origins are always explicit opt-in. Existing
      // CORS_ORIGINS entries for old Wi-Fi IPs cannot re-enable them when
      // SOFTZENO_LAN_IP is empty or points to a different private address.
      const isUntrustedPrivateLanOrigin = Boolean(
        origin &&
          isPrivateLanFrontendOrigin(origin) &&
          origin !== trustedLanOrigin,
      );
      if (
        !origin ||
        origin === trustedLanOrigin ||
        (!isUntrustedPrivateLanOrigin && environment.corsOrigins.includes(origin)) ||
        isLocalMobileDevelopmentOrigin
      ) {
        callback(null, true);
        return;
      }
      callback(new Error("Request origin is not allowed."), false);
    },
    credentials: true,
    methods: ["GET", "POST", "PATCH", "PUT", "DELETE", "OPTIONS"],
    allowedHeaders: [
      "x-softzeno-outlet-id",
      "x-outlet-id",
      "Authorization",
      "Content-Type",
      "X-Requested-With",
      "Idempotency-Key",
    ],
  });

  app.use((_req: Request, res: Response, next: NextFunction) => {
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("X-Frame-Options", "DENY");
    res.setHeader("Referrer-Policy", "no-referrer");
    res.setHeader(
      "Permissions-Policy",
      "camera=(), microphone=(), geolocation=()",
    );
    res.setHeader("Cross-Origin-Resource-Policy", "same-site");

    if (environment.isPublicDeployment) {
      res.setHeader(
        "Strict-Transport-Security",
        "max-age=31536000; includeSubDomains",
      );
    }

    next();
  });

  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
    }),
  );

  app.enableShutdownHooks();
  // Default to loopback for local development. An explicitly configured
  // SOFTZENO_LAN_IP opts into LAN access (for mobile/PWA testing), while
  // public deployments continue listening on all interfaces behind their
  // configured gateway. Private gateway mode always stays loopback-only.
  const listenAddress =
    privateGateway || (!environment.isPublicDeployment && !trustedLanIp)
      ? "127.0.0.1"
      : "0.0.0.0";
  await app.listen(environment.port, listenAddress);

  console.log(
    `SoftZeno backend started in ${environment.nodeEnv}/${environment.deploymentMode} mode on ${listenAddress}:${environment.port}.`,
  );
}

void bootstrap();
