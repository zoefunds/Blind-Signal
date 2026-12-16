FROM node:22-bookworm-slim@sha256:bb1bfa8eeb0ecbb463fc52f1b689d147b73f53cc57ab6cf0d22eb27504e27070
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
