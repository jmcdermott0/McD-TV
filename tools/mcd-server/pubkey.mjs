#!/usr/bin/env node
// Prints the PUBLIC half of the Wall feed key (~/.jarvis/wall-feed.key) as FEED_PUBKEY=<base64url>.
// The public key is not a secret: it goes in cloudflare/wall/wrangler.jsonc (vars.FEED_PUBKEY).
import { readFileSync } from "node:fs"
import { homedir } from "node:os"
import { join } from "node:path"
import { createPrivateKey, createPublicKey } from "node:crypto"

const file = process.env.WALL_KEYFILE || join(homedir(), ".jarvis", "wall-feed.key")
const pkcs8 = Buffer.from(readFileSync(file, "utf8").trim(), "base64url")
const pub = createPublicKey(createPrivateKey({ key: pkcs8, format: "der", type: "pkcs8" }))
// The raw 32-byte key is the tail of the SPKI encoding.
const raw = pub.export({ format: "der", type: "spki" }).subarray(-32)
console.log(`FEED_PUBKEY=${raw.toString("base64url")}`)
