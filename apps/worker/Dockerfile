# Build from the repo root: docker build -f apps/worker/Dockerfile .
FROM node:22-slim AS build
RUN corepack enable
WORKDIR /repo
COPY . .
RUN pnpm install --frozen-lockfile --filter @systemvigil/worker...
RUN pnpm --filter @systemvigil/worker build
RUN pnpm --filter @systemvigil/worker deploy --prod --legacy /out && cp -r apps/worker/dist /out/dist

FROM node:22-slim
ENV NODE_ENV=production
WORKDIR /app
COPY --from=build /out .
CMD ["node", "dist/server.js"]
