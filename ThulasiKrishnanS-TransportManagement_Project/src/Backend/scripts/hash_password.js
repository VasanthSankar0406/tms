// Generate the ADMIN_PASSWORD_HASH value for .env
//   node scripts/hash_password.js "my new password"
// (Drivers have their own passwords, created by the admin in the app; sign-in sessions need
// no secret since finding F5, so AUTH_TOKEN_SECRET and the --secret option are gone.)
const { hashPassword } = require('../authToken');

const arg = process.argv[2];
if (arg) {
    console.log(hashPassword(arg));
} else {
    console.log('Usage: node scripts/hash_password.js "<password>"');
    process.exit(1);
}
