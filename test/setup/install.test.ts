import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const roots: string[] = [];
after(() => roots.forEach(p => fs.rmSync(p, {recursive:true, force:true})));
function box(settings?: string) {
 const root = fs.mkdtempSync(path.join(os.tmpdir(), 'pgt-install-')); roots.push(root);
 const home = path.join(root, 'home'), agent = path.join(home, '.pi/agent'), bin = path.join(root, 'bin'), dest = path.join(agent, 'pi-gentle-tweaks');
 fs.mkdirSync(agent, {recursive:true}); fs.mkdirSync(bin);
 if(settings) fs.writeFileSync(path.join(agent,'settings.json'), settings);
 fs.writeFileSync(path.join(home,'.zshrc'), 'export USER_SETTING=1');
 const fixture = path.join(root,'fixture'); fs.mkdirSync(path.join(fixture,'pi-customize-shell/scripts'),{recursive:true});
 for(const name of ['setup.sh','install.sh','package.json']) if(fs.existsSync(path.join(repo,name))) fs.copyFileSync(path.join(repo,name),path.join(fixture,name));
 fs.writeFileSync(path.join(fixture,'pi-customize-shell/package.json'), '{"engines":{"node":"^22.19.0 || >=23.6.0"}}');
 fs.writeFileSync(path.join(fixture,'pi-customize-shell/scripts/gentle-ai-installer.mjs'), 'export const INSTALLER_VERSION="2.0.0";');
 const shim = (name:string, code:string) => fs.writeFileSync(path.join(bin,name), `#!${process.execPath}\n${code}`, {mode:0o755});
 shim('git', `const fs=require('fs');const a=process.argv.slice(2); if(a[0]==='clone') fs.cpSync(process.env.FIXTURE,a.at(-1),{recursive:true}); else if(a.includes('rev-parse')) console.log('abc123'); else if(a.includes('remote')) console.log('https://github.com/G0nz4loQu3dena/pi-gentle-tweaks.git');`);
 shim('npm', `const fs=require('fs');fs.appendFileSync(process.env.CALLS,'npm\\n');fs.mkdirSync('node_modules',{recursive:true});if(process.cwd().endsWith('pi-customize-shell')) {fs.mkdirSync('.gentle-ai/v2.0.0',{recursive:true}); fs.writeFileSync('.gentle-ai/v2.0.0/gentle-ai','#!/bin/sh\\nexit 0\\n',{mode:0o755});}`);
 shim('pi', `const fs=require('fs'),p=require('path');const a=process.argv.slice(2);fs.appendFileSync(process.env.CALLS,JSON.stringify(a)+'\\n');if(a[0]==='--version'){console.log('1.8.0');process.exit(0);}const f=p.join(process.env.PI_CODING_AGENT_DIR,'settings.json'),s=JSON.parse(fs.readFileSync(f,'utf8'));s.packages??=[];if(a[0]==='install')s.packages.push(p.relative(p.dirname(f),a[1]));fs.writeFileSync(f,JSON.stringify(s,null,2)+'\\n');`);
 const env = {PATH:`${bin}:${process.env.PATH}`, HOME:home, PI_CODING_AGENT_DIR:agent, SHELL:'/bin/zsh', PI_GENTLE_TWEAKS_DIR:dest, FIXTURE:fixture, CALLS:path.join(root,'calls'), TMPDIR:os.tmpdir()};
 const run = (args:string[]=[], extra={}) => spawnSync('/bin/bash',[path.join(repo,'install.sh'),...args],{env:{...env,...extra},encoding:'utf8',timeout:20000});
 return {root,home,agent,bin,dest,run,env};
}
function tree(p:string): unknown {return fs.readdirSync(p).sort().map(n=>{const f=path.join(p,n);return [n,fs.statSync(f).isDirectory()?tree(f):fs.readFileSync(f,'utf8')];});}
test('fresh plan writes nothing; apply registers both packages, verifies, reruns unchanged and rolls back',()=>{
 const b=box();const duplicate=path.join(b.agent,'extensions/gentle-tweaks');fs.mkdirSync(duplicate,{recursive:true});fs.writeFileSync(path.join(duplicate,'index.ts'),'// retained local extension\n');const before=tree(b.home);
 const plan=b.run(['--dry-run']);assert.equal(plan.status,0,plan.stderr);assert.match(plan.stdout,/PLAN/);assert.deepEqual(tree(b.home),before);assert.equal(fs.existsSync(b.env.CALLS),false);
 const apply=b.run();assert.equal(apply.status,0,apply.stdout+apply.stderr);assert.match(apply.stdout,/Rollback:/);assert.equal(apply.stderr,'');
 const s=JSON.parse(fs.readFileSync(path.join(b.agent,'settings.json'),'utf8'));assert.ok(s.packages.includes(path.join(b.dest,'pi-customize-shell')));assert.ok(s.packages.some((p:unknown)=>typeof p==='string' && fs.realpathSync(path.resolve(b.agent,p))===fs.realpathSync(b.dest)));assert.equal(s.theme,'Quedena-Dark');
 const verify=b.run(['--verify']);assert.equal(verify.status,0,verify.stdout+verify.stderr);assert.match(verify.stdout,/PASS/);
 const mutations=()=>fs.readFileSync(b.env.CALLS,'utf8').split('\n').filter(l=>l && !l.includes('--version')); const installed=tree(b.home),calls=mutations();const again=b.run();assert.equal(again.status,0,again.stdout+again.stderr);assert.match(again.stdout,/No changes/);assert.deepEqual(tree(b.home),installed);assert.deepEqual(mutations(),calls);
 const undo=b.run(['uninstall']);assert.equal(undo.status,0,undo.stdout+undo.stderr);assert.equal(fs.existsSync(path.join(b.agent,'settings.json')),false);assert.equal(fs.readFileSync(path.join(b.home,'.zshrc'),'utf8'),'export USER_SETTING=1');assert.equal(fs.readFileSync(path.join(duplicate,'index.ts'),'utf8'),'// retained local extension\n');
});
for(const theme of ['Gentleman-Cute','custom-theme']) test(`replaces npm gentle-pi preserving filters and other packages; rollback byte-identical (${theme})`,()=>{
 const original=`{ "theme": "${theme}", "packages": [{"source":"npm:gentle-pi@5.1.0","skills":[]},"npm:gentle-engram",{"source":"npm:other","extensions":[]}], "quietStartup":false }\n`;
 const b=box(original);const r=b.run();assert.equal(r.status,0,r.stdout+r.stderr);
 const s=JSON.parse(fs.readFileSync(path.join(b.agent,'settings.json'),'utf8'));assert.deepEqual(s.packages[0],{source:path.join(b.dest,'pi-customize-shell'),skills:[]});assert.deepEqual(s.packages.slice(1,3),['npm:gentle-engram',{source:'npm:other',extensions:[]}]);assert.equal(s.theme,theme==='Gentleman-Cute'?'Quedena-Dark':theme);
 const u=b.run(['uninstall']);assert.equal(u.status,0,u.stdout+u.stderr);assert.equal(fs.readFileSync(path.join(b.agent,'settings.json'),'utf8'),original);
});
for(const name of ['pi','node','npm','git']) test(`missing ${name} exits 1 without writing`,()=>{
 const b=box();const limited=path.join(b.root,'limited');fs.mkdirSync(limited);for(const n of ['pi','node','npm','git'])if(n!==name)fs.symlinkSync(n==='node'?process.execPath:path.join(b.bin,n),path.join(limited,n));
 const before=tree(b.home);const r=b.run(['--dry-run'],{PATH:limited});assert.equal(r.status,1);assert.equal(r.stdout,'');assert.equal(r.stderr,`Error: prerequisite '${name}' not found; install it and retry.\n`);assert.deepEqual(tree(b.home),before);assert.equal(fs.existsSync(b.env.CALLS),false);
});

test('uninstall without a recorded installation fails clearly and writes nothing (S2a rollback)', () => {
	const b = box('{"packages":["npm:gentle-pi"]}\n');
	const before = tree(b.home);
	const r = b.run(['uninstall']);
	assert.equal(r.status, 1);
	assert.doesNotMatch(r.stderr, /ENOENT/);
	assert.match(r.stderr, /^Error: No recorded installation to roll back/m);
	assert.deepEqual(tree(b.home), before);
});
