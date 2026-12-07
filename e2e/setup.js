#!/usr/bin/env node
// Creates test-vault/ from the fixtures, builds the plugin into it and launches a second Obsidian with its own profile
// and a CDP port, on macOS, Windows and Linux. Usage: node e2e/setup.js   (then: node e2e/drive.js status)
// MDMAP_CDP_PORT sets the port (9333), MDMAP_OBSIDIAN_PROFILE the profile folder, MDMAP_OBSIDIAN_BIN the Obsidian executable.
const { execSync, spawn } = require('child_process');
const fs = require('fs');
const path = require('path');

const root = path.resolve(__dirname, '..');
const vault = path.join(root, 'test-vault');
const profile = process.env.MDMAP_OBSIDIAN_PROFILE || path.join(vault, '.obsidian-profile');
const port = process.env.MDMAP_CDP_PORT || '9333';

/** The Obsidian executable: MDMAP_OBSIDIAN_BIN, or where the installer puts it on this system. */
function obsidianBinary() {
  if (process.env.MDMAP_OBSIDIAN_BIN) return process.env.MDMAP_OBSIDIAN_BIN;
  if (process.platform === 'darwin') return '/Applications/Obsidian.app/Contents/MacOS/Obsidian';
  if (process.platform === 'win32') return path.join(process.env.LOCALAPPDATA || '', 'Programs', 'Obsidian', 'Obsidian.exe');
  return 'obsidian';
}

fs.mkdirSync(path.join(vault, '.obsidian'), { recursive: true });
fs.mkdirSync(profile, { recursive: true });
fs.cpSync(path.join(__dirname, 'fixtures'), vault, { recursive: true });
fs.writeFileSync(path.join(vault, '.obsidian', 'community-plugins.json'), '["mdmap"]\n');
execSync('npm run build', { cwd: root, stdio: 'inherit', env: { ...process.env, MDMAP_VAULT: vault } });
// The profile knows only the test vault and opens it, so the scenarios never reach another vault.
const vaults = { '0123456789abcdef': { path: vault, ts: Date.now(), open: true } };
fs.writeFileSync(path.join(profile, 'obsidian.json'), JSON.stringify({ vaults }));

const binary = obsidianBinary();
if (path.isAbsolute(binary) && !fs.existsSync(binary)) {
  console.error(`Obsidian not found at ${binary}; set MDMAP_OBSIDIAN_BIN to its executable.`);
  process.exit(1);
}
console.log(`Launching Obsidian on port ${port} with profile ${profile}`);
// Detached, so the test Obsidian keeps running after this script ends; your own Obsidian is not touched.
spawn(binary, [`--user-data-dir=${profile}`, `--remote-debugging-port=${port}`], { detached: true, stdio: 'ignore' }).unref();
