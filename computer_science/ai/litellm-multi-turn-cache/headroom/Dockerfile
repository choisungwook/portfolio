FROM python:3.12-slim
RUN pip install --no-cache-dir "headroom-ai[proxy]==0.46.0"
USER nobody
ENV HOME=/tmp
CMD ["headroom", "proxy", "--host", "0.0.0.0", "--port", "8787"]
