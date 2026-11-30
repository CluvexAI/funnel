#!/usr/bin/env bash
# Install Docker Engine, CLI, containerd and Compose on Ubuntu.
# Usage: bash docker.sh   (run as a sudo-capable user, not root)
set -euo pipefail

TARGET_USER="${SUDO_USER:-$USER}"

echo "==> 1. Updating Ubuntu packages"
sudo apt-get update -y

echo "==> 2. Installing prerequisites"
sudo apt-get install -y ca-certificates curl gnupg lsb-release

echo "==> 3. Adding Docker's GPG key"
sudo install -m 0755 -d /etc/apt/keyrings
sudo curl -fsSL https://download.docker.com/linux/ubuntu/gpg -o /etc/apt/keyrings/docker.asc
sudo chmod a+r /etc/apt/keyrings/docker.asc

echo "==> 4. Adding Docker repository"
# shellcheck disable=SC1091
CODENAME="$(. /etc/os-release && echo "${UBUNTU_CODENAME:-$VERSION_CODENAME}")"
echo "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.asc] https://download.docker.com/linux/ubuntu ${CODENAME} stable" \
  | sudo tee /etc/apt/sources.list.d/docker.list > /dev/null
sudo apt-get update -y

echo "==> 5. Installing Docker Engine, CLI, containerd and Compose"
sudo apt-get install -y docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin
sudo systemctl enable --now docker

echo "==> 6. Configuring user permissions for '${TARGET_USER}'"
sudo groupadd -f docker
sudo usermod -aG docker "${TARGET_USER}"

echo "==> 7. Verifying Docker"
sudo systemctl is-active --quiet docker && echo "Docker service is running."
sudo docker --version
sudo docker compose version
sudo docker run --rm hello-world

echo
echo "Done. Log out and back in (or run 'newgrp docker') so '${TARGET_USER}' can use docker without sudo."
