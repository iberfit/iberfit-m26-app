import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import {execFileSync} from 'node:child_process';

const ROOT=process.cwd();
const SW_REPO_PATH='public/m26/sw.js';
const SW_PATH=path.join(ROOT,SW_REPO_PATH);
const CHECK=process.argv.includes('--check');
const MARKER='const APP_SHELL=/* RC58_GENERATED_APP_SHELL */';

const PUBLIC_EXTENSIONS=new Set([
  '.css',
  '.html',
  '.js',
  '.json',
  '.png',
  '.webmanifest',
  '.woff2',
]);

const EXCLUDED_REPO_PATHS=new Set([
  'public/m26/runtime-config.js',
  'public/m26/runtime-config.example.js',
  'public/m26/iberfit-sw.js',
  SW_REPO_PATH,
]);

const REQUIRED_STATIC_PATHS=Object.freeze([
  'public/isotipo-iberfit.png',
  'public/m26/assets/brand/norte/iberfit-isotipo-norte-dorado.svg',
  'public/m26/assets/brand/norte/iberfit-firma-norte-oscuro.svg',
  'public/m26/assets/brand/norte/iberfit-firma-norte-claro.svg',
  'public/m26/assets/brand/norte/iberfit-isotipo-norte-verde.svg',
  'baseline_m25_2/exercise-catalog-m25.json',
  'public/iberfit/exercises/iberfit-exercise-media-v1.json',
  'public/iberfit/exercises/iberfit-exercise-media-v2.json',
  'public/vendor/repdb/iberfit-canonical-media-map-v1.json',
  'public/m26/icons/apple-touch-icon-180.png',
  'public/m26/fonts/report-inter-regular.ttf',
  'public/m26/fonts/report-inter-bold.ttf',
  'public/m26/fonts/report-serif-regular.ttf',
  'public/m26/fonts/report-serif-bold.ttf',
  'public/m26/assets/brand/2027/iberfit-isotipo-dorado.svg',
  'public/m26/assets/brand/2027/iberfit-isotipo-verde.svg',
  'public/m26/assets/brand/2027/iberfit-firma-claro.svg',
  'public/m26/assets/brand/2027/iberfit-firma-oscuro.svg',
  'public/m26/icons/signature-favicon.ico',
]);

function normalized(value){
  return String(value||'')
    .replaceAll('\\','/')
    .replace(/^\.\/+/u,'');
}

function trackedFiles(){
  const stdout=execFileSync(
    'git',
    ['ls-files','--','src/m26','public/m26'],
    {cwd:ROOT,encoding:'utf8'}
  );

  return stdout
    .split(/\r?\n/u)
    .map(normalized)
    .filter(Boolean);
}

function webPath(repoPath){
  const value=normalized(repoPath);

  if(value.startsWith('public/m26/')){
    return `/m26/${value.slice('public/m26/'.length)}`;
  }

  if(value.startsWith('public/')){
    return `/${value}`;
  }

  if(value.startsWith('src/')){
    return `/${value}`;
  }

  if(value.startsWith('baseline_m25_2/')){
    return `/${value}`;
  }

  throw new Error(`RC58_5C_B_PRECACHE_PATH_UNMAPPED:${value}`);
}

function linkedStylesFromIndex(){
  const indexPath=path.join(ROOT,'public/m26/index.html');
  const html=fs.readFileSync(indexPath,'utf8');
  const webPaths=[
    ...html.matchAll(/href=["']([^"']+\.css)["']/giu),
  ].map((match)=>match[1]);

  const repoPaths=[];

  for(const webPathValue of webPaths){
    let repoPath;

    if(webPathValue.startsWith('/m26/')){
      repoPath=`public/m26/${webPathValue.slice('/m26/'.length)}`;
    }else if(webPathValue.startsWith('/src/')){
      repoPath=webPathValue.slice(1);
    }else if(webPathValue.startsWith('/public/')){
      repoPath=webPathValue.slice(1);
    }else{
      throw new Error(`RC58_5C_B_LINKED_CSS_PATH_UNMAPPED:${webPathValue}`);
    }

    repoPath=normalized(repoPath);

    if(path.extname(repoPath).toLowerCase()!=='.css'){
      throw new Error(`RC58_5C_B_LINKED_STYLE_NOT_CSS:${repoPath}`);
    }

    if(EXCLUDED_REPO_PATHS.has(repoPath)){
      throw new Error(`RC58_5C_B_LINKED_STYLE_FORBIDDEN:${repoPath}`);
    }

    if(!fs.existsSync(path.join(ROOT,repoPath))){
      throw new Error(`RC58_5C_B_LINKED_STYLE_MISSING:${repoPath}`);
    }

    repoPaths.push(repoPath);
  }

  return repoPaths;
}

function parseAppShellPaths(line){
  const serialized=line.slice(MARKER.length,-1);
  const paths=JSON.parse(serialized);

  if(!Array.isArray(paths)){
    throw new Error('RC58_5C_B_APP_SHELL_NOT_ARRAY');
  }

  return paths;
}

function printAppShellDiff(currentLine,expectedPaths){
  const currentPaths=parseAppShellPaths(currentLine);
  const currentSet=new Set(currentPaths);
  const expectedSet=new Set(expectedPaths);
  const missing=expectedPaths.filter((entry)=>!currentSet.has(entry));
  const extra=currentPaths.filter((entry)=>!expectedSet.has(entry));
  const maxLength=Math.max(currentPaths.length,expectedPaths.length);
  let firstOrderDivergence=-1;

  for(let index=0;index<maxLength;index+=1){
    if(currentPaths[index]!==expectedPaths[index]){
      firstOrderDivergence=index;
      break;
    }
  }

  console.error(`APP_SHELL currentPathCount: ${currentPaths.length}`);
  console.error(`APP_SHELL expectedPathCount: ${expectedPaths.length}`);
  console.error(`APP_SHELL missing: ${JSON.stringify(missing)}`);
  console.error(`APP_SHELL extra: ${JSON.stringify(extra)}`);

  if(firstOrderDivergence>=0){
    console.error(
      `APP_SHELL first order divergence: index=${firstOrderDivergence} current=${JSON.stringify(currentPaths[firstOrderDivergence]??null)} expected=${JSON.stringify(expectedPaths[firstOrderDivergence]??null)}`
    );
  }
}

const repoPaths=new Set();

for(const repoPath of trackedFiles()){
  if(EXCLUDED_REPO_PATHS.has(repoPath))continue;

  const extension=path.extname(repoPath).toLowerCase();

  if(
    repoPath.startsWith('src/m26/') &&
    !['.js','.css'].includes(extension)
  ){
    continue;
  }

  if(
    repoPath.startsWith('public/m26/') &&
    !PUBLIC_EXTENSIONS.has(extension)
  ){
    continue;
  }

  repoPaths.add(repoPath);
}

for(const linkedStyle of linkedStylesFromIndex()){
  repoPaths.add(linkedStyle);
}

for(const required of REQUIRED_STATIC_PATHS){
  if(!fs.existsSync(path.join(ROOT,required))){
    throw new Error(`RC58_5C_B_REQUIRED_STATIC_MISSING:${required}`);
  }

  repoPaths.add(required);
}

const webPaths=[...repoPaths]
  .map(webPath)
  .sort((a,b)=>a.localeCompare(b,'en'));

for(const forbidden of [
  '/m26/runtime-config.js',
  '/m26/runtime-config.example.js',
  '/m26/iberfit-sw.js',
  '/m26/sw.js',
]){
  if(webPaths.includes(forbidden)){
    throw new Error(`RC58_5C_B_FORBIDDEN_PRECACHE:${forbidden}`);
  }
}

const generatedLine=
  `${MARKER}${JSON.stringify(webPaths)};`;

const sw=fs.readFileSync(SW_PATH,'utf8').replace(/\r\n/gu,'\n');
const linePattern=/^const APP_SHELL=\/\* RC58_GENERATED_APP_SHELL \*\/.*;$/mu;
const matches=sw.match(new RegExp(linePattern.source,'gmu'))||[];

if(matches.length!==1){
  throw new Error(
    `RC58_5C_B_APP_SHELL_MARKER_COUNT:${matches.length}`
  );
}

const currentLine=matches[0];

if(CHECK){
  if(currentLine!==generatedLine){
    console.error('RC58_5C_B_APP_SHELL_STALE');
    printAppShellDiff(currentLine,webPaths);
    process.exit(1);
  }

  console.log(
    `RC58_5C_B_APP_SHELL=PASS paths=${webPaths.length}`
  );
  process.exit(0);
}

const updated=sw.replace(linePattern,generatedLine);

fs.writeFileSync(SW_PATH,updated,'utf8');

console.log(
  `RC58_5C_B_APP_SHELL=GENERATED paths=${webPaths.length}`
);