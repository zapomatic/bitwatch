# Build stage for React client
FROM --platform=$BUILDPLATFORM node:22-alpine@sha256:83d923b3c7447fd998cbada9d918d67f64efc7375a104f4ce681f0e8cd496400 AS client-builder
WORKDIR /app
COPY client/package*.json ./
RUN npm ci
COPY client/ ./
RUN npm run build

# Runtime stage for the Node.js server
FROM node:22-alpine@sha256:83d923b3c7447fd998cbada9d918d67f64efc7375a104f4ce681f0e8cd496400
WORKDIR /app

# Install production dependencies first so this layer is cached across
# server and client source changes
COPY package*.json ./
RUN npm ci --omit=dev

# Copy server files
COPY server/ ./server/

# Copy built client files
COPY --from=client-builder /app/build ./client/build

# Only the data directory must be writable by UID 1000; the code stays root-owned
RUN chown -R 1000:1000 /app/server/data

# Switch to non-root user
USER 1000

# Expose port
EXPOSE 3117

# Start the server
CMD ["node", "server/index.js"]
