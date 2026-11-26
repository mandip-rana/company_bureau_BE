# Multi-stage production build. Install only production dependencies.
# Build: docker build -f docker/Dockerfile .

# Stage 1: install deps
FROM node:20-slim AS deps
WORKDIR /app
COPY package*.json ./
RUN npm ci --only=production

# Stage 2: production image
FROM node:20-slim
WORKDIR /app
ENV NODE_ENV=production

# Install Chromium + required libs
RUN apt-get update && apt-get install -y \

    chromium \

    chromium-sandbox \

    fonts-liberation \

    libasound2 \

    libatk-bridge2.0-0 \

    libatk1.0-0 \

    libcups2 \

    libdbus-1-3 \

    libdrm2 \

    libgbm1 \

    libgtk-3-0 \

    libnspr4 \

    libnss3 \

    libx11-6 \

    libx11-xcb1 \

    libxcb1 \

    libxcomposite1 \

    libxdamage1 \

    libxext6 \

    libxfixes3 \

    libxrandr2 \

    libxshmfence1 \

    libxss1 \

    libxtst6 \

    ca-certificates \

    --no-install-recommends && \

    rm -rf /var/lib/apt/lists/*

# Puppeteer config

ENV PUPPETEER_EXECUTABLE_PATH=/usr/bin/chromium

COPY --from=deps /app/node_modules ./node_modules
COPY package*.json ./
COPY src ./src
EXPOSE 3000
RUN npm install -g pm2

CMD ["npx", "pm2-runtime", "src/server.js"]
