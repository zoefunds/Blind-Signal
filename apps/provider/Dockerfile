FROM node:22-bookworm-slim
WORKDIR /app
RUN corepack enable
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/web/package.json apps/web/package.json
COPY packages/contracts/package.json packages/contracts/package.json
RUN pnpm install --frozen-lockfile
COPY . .
RUN node scripts/download-public-artifacts.mjs
RUN pnpm exec esbuild apps/provider/src/hosted.ts --bundle --platform=node --format=esm --packages=external --outfile=dist/provider-hosted.mjs
ENV NODE_ENV=production
CMD ["node","dist/provider-hosted.mjs"]
