# Debian, not Alpine: onnxruntime-node (which runs the model) ships glibc binaries only.
FROM node:24-slim
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev
# Download the model (~110 MB) while building, so the container never fetches it at runtime.
# transformers.js keeps it in node_modules/@huggingface/transformers/.cache.
COPY src/toxicity.ts ./src/toxicity.ts
RUN node -e "import('./src/toxicity.ts').then((m) => m.loadModel())"
COPY src ./src
EXPOSE 3000
CMD ["node", "src/index.ts"]
