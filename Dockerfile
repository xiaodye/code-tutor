# Mac Mini 为 Apple Silicon；国内网络可通过构建参数切换 npm 镜像源。
ARG NODE_IMAGE=node:22-alpine

FROM ${NODE_IMAGE} AS build
# 默认使用国内 npm 镜像，避免部署机走代理拉取依赖。
ARG NPM_REGISTRY=https://registry.npmmirror.com
ENV PNPM_HOME=/pnpm
ENV PATH=/pnpm:$PATH

RUN npm config set registry "${NPM_REGISTRY}" \
 && npm install --global pnpm@11.23.0

WORKDIR /app

COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/server/package.json apps/server/package.json
COPY apps/web/package.json apps/web/package.json
COPY packages/shared/package.json packages/shared/package.json

RUN --mount=type=cache,id=pnpm-store,target=/pnpm/store \
    pnpm install --frozen-lockfile

COPY . .

# Web 由 Nitro 产出可独立运行的 .output；后端按生产依赖 deploy 出独立目录。
RUN pnpm build \
 && pnpm --filter @warm-tutor/server deploy --prod --legacy /app/runtime-server \
 && test -f /app/runtime-server/drizzle/meta/_journal.json \
 && test -f /app/runtime-server/dist/db/migrate-cli.js

FROM ${NODE_IMAGE} AS runtime
ENV NODE_ENV=production \
    TZ=Asia/Shanghai
WORKDIR /app

COPY --from=build /app/runtime-server /app/server
COPY --from=build /app/apps/web/.output /app/web

USER node
EXPOSE 3000 3001
CMD ["node", "--conditions=warm-tutor-runtime", "/app/server/dist/index.js"]
