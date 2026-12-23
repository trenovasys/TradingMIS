// Prints the SQL that gives one account a new password. Run it in phpMyAdmin.
//   node scripts/password-sql.js owner      (asks for the password)
const bcrypt = require('bcryptjs');
const readline = require('node:readline/promises');

(async () => {
  const username = process.argv[2];
  if (!/^[a-z0-9_.-]+$/i.test(username ?? '')) throw new Error('Usage: node scripts/password-sql.js <username>');
  const input = readline.createInterface({ input: process.stdin, output: process.stderr });
  const password = await input.question(`New password for ${username}: `);
  input.close();
  if (password.length < 10) throw new Error('Use at least 10 characters');
  console.log(`UPDATE app_user SET password_hash = '${bcrypt.hashSync(password, 10)}' WHERE username = '${username}';`);
})().catch((e) => {
  console.error(e.message);
  process.exit(1);
});
