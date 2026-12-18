# Multi-stage production Dockerfile for MYRA NEXUS x IRYS
# Note: Never bake .env or private keys into image layers. Inject GEMINI_API_KEY and
# optional IRYS_PRIVATE_KEY strictly at runtime via Cloud Run / Render / container env vars.

FROM node:22-alpine AS builder
WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci

COPY . .
RUN sh -c "if [ ! -f firebase-applet-config.json ] && [ -f firebase-applet-config.example.json ]; then cp firebase-applet-config.example.json firebase-applet-config.json; fi && npm run build"

FROM node:22-alpine AS runner
WORKDIR /app

ENV NODE_ENV=production
ENV PORT=8080

COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force

COPY --from=builder /app/dist ./dist
COPY --from=builder /app/server.ts ./server.ts
COPY --from=builder /app/server ./server
COPY --from=builder /app/src/shared ./src/shared
COPY --from=builder /app/firebase-applet-config.json ./firebase-applet-config.json

RUN chown -R node:node /app
USER node

EXPOSE 8080

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:' + (process.env.PORT || 8080) + '/api/health/ready').then(r => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"

CMD ["npm", "start"]
