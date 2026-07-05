FROM python:3.11-slim

# Security: system deps only if required
RUN apt-get update && \
    apt-get install -y --no-install-recommends gcc g++ unixodbc-dev && \
    rm -rf /var/lib/apt/lists/*

# Non-root user
RUN useradd -m aiuser

WORKDIR /ai

COPY requirements.txt ./
RUN pip install --no-cache-dir -r requirements.txt

COPY . .

USER aiuser

EXPOSE 8000

CMD ["python", "app.py"]
