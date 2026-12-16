FROM node:24-bookworm-slim AS build
WORKDIR /app/studio
COPY studio/package*.json ./
RUN npm ci --no-audit --no-fund && ln -s /app/studio/node_modules /app/node_modules
COPY lib /app/lib
COPY studio/ ./
RUN npm run build && npm prune --omit=dev
FROM node:24-bookworm-slim
WORKDIR /app/studio
COPY --from=build /app/studio/node_modules /app/node_modules
COPY --from=build /app/studio/dist ./dist
COPY studio/server.mjs studio/settings.mjs studio/providers.mjs studio/blender.mjs studio/build-model.py ./
COPY studio/src/ai.mjs studio/src/designs.mjs ./src/
COPY lib/glb.mjs lib/asset-design.mjs lib/entity-footprint.mjs lib/studio-scene.mjs lib/pack-limits.mjs /app/lib/
RUN mkdir -p /home/node/.ctf-rpg-studio && chown node:node /home/node/.ctf-rpg-studio
ENV STUDIO_HOST=0.0.0.0
EXPOSE 4176
USER node
CMD ["node","server.mjs"]
