#!/usr/bin/env bash
# Whole-environment installer. Never reads auth.json or shell rc contents into logs.
set -euo pipefail
for tool in pi node npm git; do
	if ! command -v "$tool" >/dev/null 2>&1; then
		printf "Error: prerequisite '%s' not found; install it and retry.\n" "$tool" >&2
		exit 1
	fi
done
node --input-type=module - "$@" <<'NODE'
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { pathToFileURL } from 'node:url';
const url = 'https://github.com/G0nz4loQu3dena/pi-gentle-tweaks.git';
const args = process.argv.slice(2);
const help = `Usage: install.sh [--dry-run | --verify | uninstall | --rollback <backup-directory>]
Installs both packages, dependencies and the native Gentle AI binary on macOS/Linux.
Requires Pi >=1.2.0, Node ^22.19.0 || >=23.6.0, npm, git; network for downloads.
Environment: HOME, PI_CODING_AGENT_DIR, PI_GENTLE_TWEAKS_DIR (absolute paths).
Rollback restores configuration byte-for-byte, discarding subsequent edits;
checkouts, dependency files and timestamped backups are retained. Restart Pi afterward.`;
const fail = message => { throw new Error(message); };
const run = (command, argv, cwd, capture=false) => {
 const r = spawnSync(command, argv, {cwd, encoding:'utf8', stdio:capture?'pipe':'inherit'});
 if(r.error || r.status !== 0) fail(`${command} failed (exit ${r.status ?? 'unavailable'}); fix the reported failure and retry, or use the printed rollback command.`);
 return capture ? r.stdout.trim() : '';
};
try {
 if(args[0]==='--help' || args[0]==='-h') { console.log(help); process.exit(0); }
 if(args.length && !(['--dry-run','--verify','uninstall'].includes(args[0]) && args.length===1) && !(args[0]==='--rollback' && args.length===2)) { console.error(help); process.exit(2); }
 const [major,minor] = process.versions.node.split('.').map(Number);
 if(!((major===22 && minor>=19) || (major===23 && minor>=6) || major>=24)) fail('Node ^22.19.0 || >=23.6.0 is required; upgrade Node and retry.');
 if(!['darwin','linux'].includes(process.platform)) fail('Only macOS and Linux are supported.');
 const home=process.env.HOME, agent=process.env.PI_CODING_AGENT_DIR || path.join(home || '', '.pi/agent');
 const dest=process.env.PI_GENTLE_TWEAKS_DIR || path.join(agent,'pi-gentle-tweaks');
 for(const p of [home,agent,dest]) if(!p || !path.isAbsolute(p)) fail('HOME, PI_CODING_AGENT_DIR and PI_GENTLE_TWEAKS_DIR must be absolute paths.');
 const settings=path.join(agent,'settings.json'), state=path.join(agent,'pi-gentle-install.json');
 const shell=path.basename(process.env.SHELL || '');
 if(!['bash','zsh'].includes(shell)) fail('Set SHELL to your bash or zsh executable before installing; other shells need manual setup.');
 const rc=path.join(home,shell==='zsh'?'.zshrc':'.bashrc');
 const exists=p=>fs.existsSync(p);
 const safe=p=>{ if(fs.lstatSync(p,{throwIfNoEntry:false})?.isSymbolicLink()) fail(`Refusing symlink target: ${p}; use a real installation/configuration file.`); };
 for(const p of [settings,rc,state,dest]) safe(p);
 const readSettings=()=>{
  if(!exists(settings)) return {};
  let s; try {s=JSON.parse(fs.readFileSync(settings,'utf8'));} catch {fail('settings.json must contain valid JSON; fix it before retrying.');}
  if(!s || typeof s!=='object' || Array.isArray(s) || (s.packages!==undefined && !Array.isArray(s.packages))) fail('settings.json must be an object with a packages array.');
  return s;
 };
 const rollbackCommand=backup=>`PI_CODING_AGENT_DIR=${quote(agent)} PI_GENTLE_TWEAKS_DIR=${quote(dest)} bash ${quote(path.join(dest,'install.sh'))} --rollback ${quote(backup)}`;
 function quote(s) {return "'"+s.replaceAll("'", "'\\''")+"'";}
 if(args[0]==='uninstall' || args[0]==='--rollback') {
  if(args[0]==='uninstall' && !fs.existsSync(state)) fail('No recorded installation to roll back (nothing changed).');
  const backup=args[0]==='--rollback'?path.resolve(args[1]):JSON.parse(fs.readFileSync(state,'utf8')).backup;
  const manifest=JSON.parse(fs.readFileSync(path.join(backup,'manifest.json'),'utf8'));
  if(manifest.agent!==agent || manifest.home!==home) fail('Backup belongs to a different HOME or agent directory.');
  console.log('Rollback discards settings/rc changes since this backup; current files are retained alongside it.');
  const stamp=Date.now();
  for(const item of manifest.files) {
   safe(item.target);
   if(exists(item.target)) fs.renameSync(item.target,`${item.target}.pre-rollback-${stamp}`);
   if(item.existed) fs.copyFileSync(path.join(backup,item.name),item.target);
  }
  for(const item of manifest.duplicates) {
   if(exists(item.target)) continue;
   const migrated=fs.readdirSync(agent).filter(n=>n.startsWith('pi-gentle-tweaks-migrated-')).sort().reverse().map(n=>path.join(agent,n,item.name)).find(exists);
   if(migrated) fs.renameSync(migrated,item.target);
  }
  // Keep the manifest, backups and npm gentle-pi installation for recovery.
  console.log('Restored previous configuration. Restart Pi. Checkout and dependencies retained.');
  process.exit(0);
 }
 readSettings();
 const shellDir=path.join(dest,'pi-customize-shell');
 const desiredSettings=()=>{
  const s=readSettings(); let found=false;
  s.packages=(s.packages || []).flatMap(p=>{
   const src=typeof p==='string'?p:p?.source;
   if(typeof src==='string' && (/^npm:gentle-pi(?:@.*)?$/.test(src) || (!src.includes(':') && path.resolve(agent,src)===shellDir))) {
    if(found) return []; found=true;
    return [typeof p==='string'?shellDir:{...p,source:shellDir}];
   }
   // A managed git root entry would otherwise load the same extensions twice.
   if(typeof src==='string' && /^(?:git:github\.com\/|https:\/\/github\.com\/)G0nz4loQu3dena\/pi-gentle-tweaks(?:\.git)?(?:@[^/]+)?\/?$/.test(src)) return [typeof p==='string'?dest:{...p,source:dest}];
   return [p];
  });
  if(!found) s.packages.unshift(shellDir);
  if(s.theme===undefined || s.theme==='Gentleman-Cute') s.theme='Quedena-Dark';
  return s;
 };
 const writeSettings=()=>{
  const s=desiredSettings();
  if(JSON.stringify(readSettings())!==JSON.stringify(s)) fs.writeFileSync(settings,JSON.stringify(s,null,2)+'\n',{mode:0o600});
 };
 if(args[0]==='--dry-run') {
  console.log(`PLAN (no writes):\n1. Check Pi >=1.2.0 and Node engines.\n2. Clone/update ${url} (main, fast-forward only) into ${dest}; refuse dirty or foreign checkouts.\n3. Install real npm dependencies in both packages; run shell postinstall for integrity-checked Gentle AI.\n4. Back up settings.json and ${rc} to timestamped private backups.\n5. Replace npm:gentle-pi with absolute ${shellDir}, preserving filters and other packages; select Quedena-Dark only for absent/Gentleman-Cute theme.\n6. Run setup.sh apply --source ${dest} --shell-source ${shellDir} --yes (root registration, duplicate migration, shell block).\n7. Print exact rollback command; restart Pi. No auth/credentials are read.`);
  process.exit(0);
 }
 if(args[0]!=='--verify') {
  if(exists(dest)) {
   if(run('git',['-C',dest,'remote','get-url','origin'],undefined,true)!==url) fail('Existing destination is not the installer repository; choose a different PI_GENTLE_TWEAKS_DIR.');
   if(run('git',['-C',dest,'status','--porcelain'],undefined,true)) fail('Checkout has local changes; preserve them and use a clean destination.');
   run('git',['-C',dest,'pull','--ff-only','origin','main'],undefined,true);
  } else {
   fs.mkdirSync(path.dirname(dest),{recursive:true});
   run('git',['clone','--branch','main','--single-branch',url,dest]);
  }
 }
 const binaryVersion=(await import(pathToFileURL(path.join(shellDir,'scripts/gentle-ai-installer.mjs')).href)).INSTALLER_VERSION;
 const binary=path.join(shellDir,'.gentle-ai',`v${binaryVersion}`,'gentle-ai');
 const ready=()=>{
  for(const p of [path.join(dest,'node_modules'),path.join(shellDir,'node_modules'),path.join(shellDir,'.gentle-ai'),path.dirname(binary),binary]) {
   safe(p); if(!exists(p)) return false;
  }
  try {fs.accessSync(binary,fs.constants.X_OK);} catch {return false;} return true;
 };
 const setup=(command,capture=false)=>run('bash',[path.join(dest,'setup.sh'),command,'--source',dest,'--shell-source',shellDir,'--yes'],dest,capture);
 if(args[0]==='--verify') {
  if(!ready()) fail('Dependencies/native binary missing; run install.sh again.');
  if(JSON.stringify(readSettings())!==JSON.stringify(desiredSettings())) fail('Shell package or theme defaults are not configured; run install.sh again.');
  setup('verify'); console.log('PASS whole environment (static checks); restart Pi and check /qs:settings.'); process.exit(0);
 }
 const revision=run('git',['-C',dest,'rev-parse','HEAD'],undefined,true);
 const fingerprint=createHash('sha256').update(revision).update(fs.readFileSync(path.join(dest,'package.json'))).update(fs.readFileSync(path.join(shellDir,'package.json'))).digest('hex');
 const previous=exists(state)?JSON.parse(fs.readFileSync(state,'utf8')):null;
 const dependenciesChanged=previous?.fingerprint!==fingerprint || !ready();
 const settingsChanged=JSON.stringify(readSettings())!==JSON.stringify(desiredSettings());
 const plan=setup('doctor',true);
 if(!dependenciesChanged && !settingsChanged && plan.includes('(nothing to do - already applied)')) {
  console.log('No changes; already installed.'); console.log('Rollback: '+rollbackCommand(previous.backup)); process.exit(0);
 }
 const backup=path.join(agent,`pi-gentle-backup-${new Date().toISOString().replaceAll(':','-')}-${process.pid}`);
 fs.mkdirSync(backup,{recursive:true,mode:0o700});
 const files=[settings,rc,state].map((target,i)=>({target,name:`file-${i}`,existed:exists(target)}));
 for(const item of files) if(item.existed) fs.copyFileSync(item.target,path.join(backup,item.name));
 const duplicates=['gentle-tweaks','usage-footer'].map(name=>({name,target:path.join(agent,'extensions',name)})).filter(x=>exists(x.target));
 fs.writeFileSync(path.join(backup,'manifest.json'),JSON.stringify({home,agent,files,duplicates},null,2));
 console.log('Rollback: '+rollbackCommand(backup));
 // Record rollback before any mutation, including a failed npm/postinstall.
 fs.writeFileSync(state,JSON.stringify({backup,fingerprint:null},null,2)+'\n',{mode:0o600});
 if(dependenciesChanged) {
  const piVersion=run('pi',['--version'],undefined,true).match(/(\d+)\.(\d+)\.(\d+)/);
  if(!piVersion || (+piVersion[1]===0 || (+piVersion[1]===1 && +piVersion[2]<2))) fail('Pi >=1.2.0 is required; upgrade Pi and retry.');
  for(const cwd of [dest,shellDir]) {
   safe(path.join(cwd,'node_modules'));
   if(cwd===shellDir) {safe(path.join(shellDir,'.gentle-ai')); safe(path.dirname(binary));}
   const locked=exists(path.join(cwd,'package-lock.json'));
   run('npm',[locked?'ci':'install','--omit=dev','--omit=peer','--no-audit','--no-fund',...(locked?[]:['--package-lock=false'])],cwd);
  }
 }
 if(!ready()) fail('npm did not provide real dependencies and an executable Gentle AI binary; ensure lifecycle scripts are enabled and retry.');
 writeSettings();
 setup('apply');
 setup('verify');
 fs.writeFileSync(state,JSON.stringify({backup,fingerprint},null,2)+'\n',{mode:0o600});
 console.log('Installed whole environment. Restart Pi (and open a new shell).');
 console.log('Rollback: '+rollbackCommand(backup));
} catch(error) {
 console.error('Error: '+error.message); process.exit(1);
}
NODE
