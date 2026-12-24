#!/bin/bash
# Removes the McD-Server Jarvis jobs and their folder. The feed key (~/.jarvis/wall-feed.key), the house
# guide (JarvisGuide) and the TVs are left as they are.
for n in feed tvupdate serve; do
  launchctl bootout "gui/$(id -u)/com.mcd.jarvisserver.$n" 2>/dev/null || true
  rm -f "$HOME/Library/LaunchAgents/com.mcd.jarvisserver.$n.plist"
done
"$HOME/Library/Application Support/JarvisServer/platform-tools/adb" kill-server 2>/dev/null || true
rm -rf "$HOME/Library/Application Support/JarvisServer"
echo "McD-Server Jarvis jobs removed."
