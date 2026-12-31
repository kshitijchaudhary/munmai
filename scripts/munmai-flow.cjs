// Node 24, no added packages or model calls. Use "help" to see commands.
// setup creates a sibling worktree at the locally fetched origin/mvp-core.
// It never stashes, resets, installs packages, stages, commits, pushes or deploys.
'use strict';
const fs=require('node:fs'), path=require('node:path'), {spawnSync}=require('node:child_process');
const mode=process.argv[2]||'plan';
const guide=`# Munmai engineering workflow

Work on one user-visible outcome per task. Follow the user's current scope.
Start with git status --short --branch. Preserve unrelated changes and untracked files.
Read only the affected code, tests and applicable nested instructions. Keep mobile parked unless requested.
Never expose .env contents, tokens, personal financial records or real user data. Use synthetic fixtures.

## Routing
- The owner defines the outcome and explains the failure case. Dot maintains one backlog entry per milestone.
- Use local commands for routine validation. Use Instant for short explanations of sanitized errors.
- Codex owns one bounded change. No parallel agents by default. Avoid extra audits and dependency changes.
- Escalate to deeper review for money, authentication, privacy, schema changes or a repeated unexplained failure.
- Browser review covers the affected interaction, keyboard, both themes and a narrow viewport. Use test data.

## Method
1. State the expected behavior and one failure case. Reproduce or write a focused regression test.
2. Make the smallest change that satisfies both. Preserve cents, date boundaries and account isolation.
3. From the repository root use node scripts/munmai-flow.cjs plan then node scripts/munmai-flow.cjs check.
   The helper covers local web and server checks. Report skipped checks. Use GitHub Actions for full browser,
   MongoDB integration and mobile validation. Check the PR commit matches the tested revision.
4. If the same fix fails twice, stop the loop. Report evidence, the next hypothesis and the smallest next test.
5. Before an authorized commit, stage named paths only and inspect git diff --cached and git diff --cached --check.
   Separate tooling, features and upgrades. Use a conventional commit. Respect publication and merge approvals.

## Handoff
Keep it under 100 words when practical. Include branch and SHA, intent, change and why, checks with skips,
remaining risk, rollback and one next action. Never call an unverified path complete.
For a merged squash commit, rollback via a reviewed revert. Never rewrite shared history.
`;
function stop(message){console.error(message);process.exit(1)}
function run(cmd,args,cwd=process.cwd()){
 const r=spawnSync(cmd,args,{cwd,encoding:'utf8',maxBuffer:32*1024*1024,env:{...process.env,FORCE_COLOR:'0'}});
 if(r.error) stop(r.error.message);
 if(r.status!==0){
  const lines=(r.stdout+'\n'+r.stderr).trim().split(/\r?\n/);
  const i=lines.findIndex(l=>/not ok|error|fail|✖/i.test(l));
  stop('Stopped at '+cmd+' '+args.join(' ')+'\n'+lines.slice(i<0?-12:Math.max(i-1,0),i<0?undefined:i+14).join('\n').slice(0,1800)+'\nCheck locally and remove private values before sharing.');
 }
 return r.stdout;
}
const git=(...args)=>run('git',args);
if(mode==='help'){console.log('setup = separate local worktree and instructions\nplan = read-only scope summary (default)\nroute = recommend local checks and reviewers from Git paths\ncheck = local lint, tests, build as applicable\nhandoff = short Git summary for review');process.exit(0)}
if(!['setup','plan','route','check','handoff'].includes(mode))stop('Unknown command. Use help.');
const root=git('rev-parse','--show-toplevel').trim();
process.chdir(root);
if(!['client/package.json','server/package.json','mobile/app.json'].every(p=>fs.existsSync(p))||JSON.parse(fs.readFileSync('mobile/app.json')).expo?.slug!=='munmai')stop('Expected the Munmai repository.');
const base='origin/mvp-core';
const branch=git('branch','--show-current').trim(),sha=git('rev-parse','--short','HEAD').trim();
console.log('Munmai | '+branch+' | '+sha);
if(mode==='setup'){
 const dest=path.join(path.dirname(root),'munmai-workflow');
 if(fs.existsSync(dest))stop('Existing munmai-workflow folder preserved. Open it and run plan.');
 const commit=git('rev-parse','--verify',base+'^{commit}').trim();
 const paths=['AGENTS.md','AGENTS.override.md','scripts/munmai-flow.cjs'];
 if(git('ls-tree','--name-only',commit,'--',...paths).trim())stop('Existing workflow files found on base. Review manually. No files overwritten.');
 git('worktree','add','--no-track','-b','chore/munmai-workflow',dest,commit);
 fs.mkdirSync(path.join(dest,'scripts'),{recursive:true});
 fs.writeFileSync(path.join(dest,'AGENTS.md'),guide,{flag:'wx'});
 fs.copyFileSync(__filename,path.join(dest,'scripts/munmai-flow.cjs'),fs.constants.COPYFILE_EXCL);
 console.log('Created '+dest+' at '+commit.slice(0,10)+'. Original checkout preserved. Open this folder in Cursor. Run node scripts/munmai-flow.cjs plan');
 process.exit(0);
}
const start=git('merge-base','HEAD',base).trim();
const paths=(...args)=>git(...args).split('\0').filter(Boolean);
const untracked=paths('ls-files','--others','--exclude-standard','-z');
const changed=(...refs)=>paths('diff','--no-ext-diff','--no-textconv','--no-renames','--name-only','-z',...refs,'--');
const files=[...new Set([...changed(start),...untracked])];
if(mode==='route'){
 // Include index-only changes even when the working tree reverses them.
 const staged=changed('--cached','HEAD'), unstaged=changed();
 const pending=[...new Set([...staged,...unstaged,...untracked])];
 const focus=pending.length ? pending : files;
 console.log('Read-only recommendations | '+staged.length+' staged, '+unstaged.length+' unstaged, '+untracked.length+' untracked');
 console.log(pending.length?'Focus: pending paths. check still covers the full branch.':'Focus: branch vs merge base of '+base);
 if(!focus.length){console.log('No changes. No agent needed.');process.exit(0)}
 if([...files,...pending].some(f=>/(^|\/)\.env($|\.)|\.(pem|key|pfx|p12)$|credentials|secrets?|(^|\/)\.npmrc$|id_(rsa|ed25519)/i.test(f)))
   stop('Potential secret path. Inspect privately before any review. No file names displayed.');
 const tool=f=>/^scripts\/munmai-(flow|review)\.cjs$/.test(f);
 const md=f=>/\.md$/.test(f);
 const any=re=>focus.some(f=>re.test(f));
 const sensitive=any(/auth|session|token|privacy|schema|migrat|payment|money|cash|budget|debt|transaction|planning|settle|expense|income|balance|financial|account|receipt|split|currency|payday|safe[-_]?to[-_]?spend/i);
 const ui=focus.some(f=>/^client\//.test(f)&&!md(f)&&!/(^|\/)(__tests__|tests?)\/|\.(test|spec)\./.test(f));
 const manual=focus.some(f=>!tool(f)&&!md(f)&&!/^(client|server|mobile)\//.test(f));
 const parked=any(/^mobile\//);
 if(parked)console.log('Mobile parked. Keep mobile work separate.');
 if(manual)console.log('Owner: inspect unknown paths before running checks.');
 if(untracked.length)console.log('Inspect untracked files manually. Git diff excludes them.');
 if(focus.some(tool))console.log('Tooling: syntax check and a focused behavior test.');
 if(focus.some(md))console.log('Docs: verify instructions and command examples locally.');
 if(focus.some(f=>/^client\//.test(f)&&!md(f)))console.log('Client: lint, tests and build.');
 if(focus.some(f=>/^server\//.test(f)&&!md(f)))console.log('Server: tests with isolated fixtures.');
 if(sensitive)console.log('Owner: verify sensitive logic with regression tests. Escalate one bounded question to Codex if needed.');
 if(ui)console.log('Skydive: independently verify affected screens with synthetic data, both themes and narrow layout.');
 if(!manual&&!parked&&!sensitive){
   const eligible=f=>/\.(?:[cm]?[jt]sx?|css|md)$/i.test(f);
   const command=pending.length?'--staged':'--last';
   const candidates=pending.length?staged:(git('rev-list','--count',start+'..HEAD').trim()==='1'?files:[]);
   const file=candidates.find(f=>eligible(f)&&/^[\w./ ()@-]+$/.test(f));
   if(file&&fs.existsSync('scripts/munmai-review.cjs'))
     console.log("Optional Ollama after inspecting this file for private data (small patches only): node scripts/munmai-review.cjs "+command+" '"+file+"'");
   else console.log('Skip Ollama. No matching staged file or single-commit scope.');
 }
 const blocked=[...files,...pending].some(f=>/^mobile\//.test(f)||(!tool(f)&&!md(f)&&!/^(client|server)\//.test(f)));
 if(!blocked&&files.length)console.log('Local validation: node scripts/munmai-flow.cjs check');
 else if(blocked)console.log('Review mixed scope before branch validation.');
 else console.log('Inspect staged and unstaged differences separately. Branch diff is empty.');
 console.log('Path hints only. Inspect the diff for missed risks. No agents launched or checks run.');
 process.exit(0);
}
const scopes=new Set();
for(const f of files){
 if(/(^|\/)\.env($|\.)|\.(pem|key)$/i.test(f))stop('Environment or key file in scope. Review locally before proceeding.');
 if(/^scripts\/munmai-(flow|review)\.cjs$/.test(f))scopes.add('tool');
 else if(f.endsWith('.md'))scopes.add('docs');
 else if(/^(client|server|mobile)\//.test(f))scopes.add(f.split('/')[0]);
 else scopes.add('manual');
}
console.log('Scope: '+([...scopes].join(', ')||'clean')+' | '+files.length+' path(s) vs merge base and working tree');
console.log(files.slice(0,12).join('\n'));
if(files.length>12)console.log('See git status and git diff for remaining paths.');
if(scopes.has('tool'))console.log('Tool: syntax check. Test behavior separately.');
if(scopes.has('client'))console.log('Web: lint, tests, build. Browser fixtures require CI or configured local runtime.');
if(scopes.has('server'))console.log('Server: tests. Integration fixtures require isolated test databases in CI.');
if(scopes.has('mobile')||scopes.has('manual'))console.log('Manual scope review required. Mobile checks are parked.');
if(mode==='handoff'){
 console.log('Goal: ___\nCause and change: ___\nVerified / skipped: ___\nRisk and rollback: ___\nNext action: ___');process.exit(0)
}
if(mode!=='check'||!files.length)process.exit(0);
if(scopes.has('mobile')||scopes.has('manual'))stop('Review mixed scope before running checks.');
git('diff','--check',start,'--');
for(const file of files){
 if(/^scripts\/munmai-(flow|review)\.cjs$/.test(file)&&fs.existsSync(file))run(process.execPath,['--check',file]);
}
let partial=false;
for(const dir of ['client','server']){
 if(!scopes.has(dir))continue;
 if(!fs.existsSync(dir+'/node_modules'))stop('Missing '+dir+' dependencies. Review the lockfile and use npm ci in '+dir+' before retrying.');
 for(const task of dir==='client'?['lint','test','build']:['test']){
  console.log(dir+' / '+task);
  const result=process.platform==='win32'?run('cmd.exe',['/d','/s','/c','npm run '+task],dir):run('npm',['run',task],dir);
  if(task==='test'){
   const summary=result.split(/\r?\n/).filter(l=>/^(#|ℹ) (tests|pass|fail|skipped|todo|cancelled) /.test(l)).join('\n');
   console.log(summary);
   if(!/^(#|ℹ) pass [1-9]/m.test(summary)||! /^(#|ℹ) skipped 0\s*$/m.test(summary)||/(todo|cancelled) [1-9]/.test(summary))partial=true;
  }
 }
}
if(partial)stop('Partial coverage. Check skipped or missing results in CI before merging.');
console.log('Selected checks passed. Review untracked files separately. CI and user acceptance remain independent.');
