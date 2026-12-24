#!/bin/bash
# Runs the McD-Server status page in the foreground for launchd.
DIR="$HOME/Library/Application Support/JarvisServer"
NODE="$HOME/Library/Application Support/JarvisGuide/node/bin/node"
until [ -x "$NODE" ]; do sleep 30; done
exec "$NODE" "$DIR/server.js"
