#!/usr/bin/env node
// Makes the feed builder's Ed25519 key pair on McD-Server, once.
// The private key goes to ~/.jarvis/wall-feed.key (mode 600) and never leaves the machine.
// Prints the PUBLIC key: put it in cloudflare/wall/wrangler.jsonc as vars.FEED_PUBKEY (it is not a secret).
// Refuses to overwrite an existing key; delete the file by hand to start over.
import { existsSync, mkdirSync, writeFileSync } from "node:fs"
import { homedir } from "node:os"
import { join } from "node:path"

const dir = join(homedir(), ".jarvis")
const file = process.env.WALL_KEYFILE || join(dir, "wall-feed.key")
if (existsSync(file)) { console.error(`${file} already exists. Not replacing it.`); process.exit(1) }
mkdirSync(dir, { recursive: true, mode: 0o700 })
const pair = await crypto.subtle.generateKey({ name: "Ed25519" }, true, ["sign", "verify"])
const priv = Buffer.from(await crypto.subtle.exportKey("pkcs8", pair.privateKey)).toString("base64url")
const pub = Buffer.from(await crypto.subtle.exportKey("raw", pair.publicKey)).toString("base64url")
writeFileSync(file, priv + "\n", { mode: 0o600 })
console.log(`Private key saved to ${file}`)
console.log(`FEED_PUBKEY=${pub}`)
