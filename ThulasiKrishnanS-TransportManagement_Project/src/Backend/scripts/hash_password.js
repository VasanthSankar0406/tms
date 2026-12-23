// Generate values for .env
//   node scripts/hash_password.js "my new password"   → ADMIN_PASSWORD_HASH / DRIVER_PASSWORD_HASH value
//   node scripts/hash_password.js --secret             → AUTH_TOKEN_SECRET value
const crypto = require('crypto');
const { hashPassword } = require('../authToken');

const arg = process.argv[2];
if (arg === '--secret') {
    console.log(crypto.randomBytes(48).toString('hex'));
} else if (arg) {
    console.log(hashPassword(arg));
} else {
    console.log('Usage: node scripts/hash_password.js "<password>"   or   node scripts/hash_password.js --secret');
    process.exit(1);
}
