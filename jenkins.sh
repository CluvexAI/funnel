#!/usr/bin/env bash
# Install Jenkins LTS (OpenJDK 21) on Ubuntu and prepare it as the 'docker' agent the Jenkinsfile expects.
# Run docker.sh first, then:  bash jenkins.sh   (as a sudo-capable user)
# Guide: "Jenkins Pipeline deployment - step by step guide.md", Part 3.
set -euo pipefail

JENKINS_KEY_URL="https://pkg.jenkins.io/debian-stable/jenkins.io-2026.key"
JENKINS_PORT=8080

echo "==> 1. Updating packages and installing prerequisites"
sudo apt-get update -y
# git + openssh-client: checkout and the ssh/scp deploy stage in the Jenkinsfile.
sudo apt-get install -y ca-certificates curl wget fontconfig git openssh-client

echo "==> 2. Checking Java 21"
if ! java -version 2>&1 | grep -q 'version "21'; then
  echo "Java 21 not found: installing OpenJDK 21"
  sudo apt-get install -y openjdk-21-jre
fi
java -version
which java

echo "==> 3. Downloading the Jenkins GPG key"
sudo install -m 0755 -d /etc/apt/keyrings
sudo wget -q -O /etc/apt/keyrings/jenkins-keyring.asc "${JENKINS_KEY_URL}"
sudo chmod a+r /etc/apt/keyrings/jenkins-keyring.asc

echo "==> 4. Adding the Jenkins stable repository"
echo "deb [signed-by=/etc/apt/keyrings/jenkins-keyring.asc] https://pkg.jenkins.io/debian-stable binary/" \
  | sudo tee /etc/apt/sources.list.d/jenkins.list > /dev/null

echo "==> 5. Installing Jenkins"
sudo apt-get update -y
sudo apt-get install -y jenkins

echo "==> 6. Letting Jenkins use Docker (agent { docker { ... } } stages)"
if command -v docker > /dev/null 2>&1; then
  sudo groupadd -f docker
  sudo usermod -aG docker jenkins
else
  echo "WARNING: Docker is not installed. Run docker.sh, then: sudo usermod -aG docker jenkins && sudo systemctl restart jenkins"
fi

echo "==> 7. Enabling and starting Jenkins"
sudo systemctl enable jenkins
sudo systemctl restart jenkins   # restart so the docker group membership applies

echo "==> 8. Waiting for Jenkins on port ${JENKINS_PORT}"
for _ in $(seq 1 60); do
  if curl -fsS -o /dev/null "http://localhost:${JENKINS_PORT}/login" 2>/dev/null; then break; fi
  sleep 2
done
sudo systemctl --no-pager status jenkins | head -n 5
if command -v docker > /dev/null 2>&1; then
  sudo -u jenkins docker ps > /dev/null && echo "Jenkins can run Docker."
fi

echo "==> 9. Initial admin password"
PASSWORD_FILE=/var/lib/jenkins/secrets/initialAdminPassword
if sudo test -f "${PASSWORD_FILE}"; then
  sudo cat "${PASSWORD_FILE}"
else
  echo "Not created yet. Run later: sudo cat ${PASSWORD_FILE}"
fi

cat <<EOF

Done. Next steps:
  1. Open http://YOUR_SERVER_IP:${JENKINS_PORT} (on AWS, allow TCP ${JENKINS_PORT} from your IP /32 only).
  2. Paste the password above, choose "Install suggested plugins", create the admin user.
  3. Install the plugins from guide Step 3.1: Docker Pipeline, GitHub Branch Source, SSH Credentials,
     Lockable Resources, Pipeline: Milestone Step, JUnit, Timestamper, AnsiColor, Workspace Cleanup, HTML Publisher.
  4. Manage Jenkins -> Nodes -> Built-In Node -> Configure -> Labels: add "docker".
Logs: sudo journalctl -u jenkins -f
EOF
