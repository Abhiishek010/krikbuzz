FROM node:24-bookworm-slim
WORKDIR /app
COPY package*.json ./
RUN npm ci --ignore-scripts --omit=dev --no-audit --no-fund
COPY . .
RUN npm run build && mkdir -p /app/data && chown node:node /app/data
ENV HOST=0.0.0.0 PORT=3000
USER node
VOLUME ["/app/data"]
EXPOSE 3000
CMD ["npm","start"]
