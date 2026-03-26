This is the static UI for `stdout.online`. It is meant to be deployed separately from `stdout-server`.

The page is plain HTML/CSS/JS, served from a small nginx container. Runtime config is injected into `public/config.js` from environment variables when the container starts.

## Local Dev Script

Run the development container:

```bash
./run.sh
```

Stop it:

```bash
./stop.sh
```

The script bind-mounts the UI source into nginx, so local HTML/CSS/JS changes are visible on refresh without rebuilding an image.

## Run With Docker

Build:

```bash
docker build -t stdout-ui .
```

Run:

```bash
docker run --rm -p 8080:80 \
  -e STDOUT_WS_URL=ws://localhost:10661 \
  -e STDOUT_INGEST_URL=http://localhost:10661/log \
  stdout-ui
```

Open [http://localhost:8080](http://localhost:8080).

## Render

Deploy this repo as a `Web Service` with the Docker runtime.

Set:

- `STDOUT_WS_URL` to your server's public `wss://...` URL
- `STDOUT_INGEST_URL` to your server's public `https://.../log` URL

The container serves the static UI from nginx and writes `public/config.js` from those environment variables at startup.

## Config

- `STDOUT_WS_URL` default: `ws://localhost:10661`
- `STDOUT_INGEST_URL` default: `http://localhost:10661/log`
- `PORT` default: `80`
