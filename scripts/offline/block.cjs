// Regression guard for Node networking paths. This is not an OS sandbox.
const block = () => process.exit(88)
globalThis.fetch = block
require("node:net").Socket.prototype.connect = block
require("node:dgram").Socket.prototype.send = block
require("node:dns").lookup = block
require("node:dns").promises.lookup = block
require("node:module").syncBuiltinESMExports()
