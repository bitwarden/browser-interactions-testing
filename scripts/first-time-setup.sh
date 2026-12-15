#!/usr/bin/env bash

set -e

# Check for script requirements
if ! command -v pnpm >/dev/null 2>&1; then
  echo "Error: pnpm is required but was not found on PATH. Install it (https://pnpm.io/installation, e.g. 'corepack enable' or 'npm install -g pnpm@12.21.0') and re-run this script."
  exit 1
fi

# npm is still required: the Bitwarden CLI is installed globally with it, and the
# clients and test-the-web repositories this script sets up are npm-based.
if ! command -v npm >/dev/null 2>&1; then
  echo "Error: npm is required but was not found on PATH. Please install Node.js (which includes npm) and re-run this script."
  exit 1
fi

if ! docker compose version >/dev/null 2>&1; then
  echo "Error: docker compose is required but was not found. Please install Docker Desktop (or the Docker Compose v2 plugin) and re-run this script."
  exit 1
fi

projectRoot="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"

if [ ! -f "${projectRoot}/.env" ]; then
  if [ ! -f "${projectRoot}/.env.example" ]; then
    echo "Error: neither .env nor .env.example was found in ${projectRoot}. Cannot bootstrap environment file."
    exit 1
  fi
  echo "No .env file found; copying .env.example to .env for subsequent setup scripts to populate."
  cp "${projectRoot}/.env.example" "${projectRoot}/.env"
fi

pnpm run setup:ssl

# Install/use the Node version pinned in .nvmrc, if nvm is installed
if [ -s "${NVM_DIR:-$HOME/.nvm}/nvm.sh" ]; then
  export NVM_DIR="${NVM_DIR:-$HOME/.nvm}"
  . "${NVM_DIR}/nvm.sh"
  cd "${projectRoot}"
  nvm install || echo "Warning: 'nvm install' command failed; continuing with the currently active Node version."
else
  echo "nvm not detected; skipping 'nvm install'. Ensure your active Node version matches ${projectRoot}/.nvmrc."
fi

npm install -g @bitwarden/cli@2026.8.0

pnpm install --frozen-lockfile
pnpm exec playwright install --with-deps chromium

pnpm run setup:extension
pnpm run build:extension
pnpm run setup:install
pnpm run setup:crypto

# nginx reads the certificate into memory at startup, so an already-running
# container would keep serving the certificate 'setup:ssl' just replaced
docker compose up -d --build --remove-orphans --force-recreate --wait --wait-timeout 60
pnpm run seed:vault:account
pnpm run seed:vault:ciphers
pnpm run seed:vault:import

pnpm run setup:test-site
