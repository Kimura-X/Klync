#!/usr/bin/env node
// Run this trusted tool against a directory of approved data files only.
// The same output can be packed offline or served as a repository snapshot.
'use strict';
const fs=require('node:fs'),path=require('node:path');
require('../work/client/ui/theme-engine.js');
const T=globalThis.KlyncThemes;
const suffix='.klync-theme.json';
function compile(directory){
  const files=fs.readdirSync(directory,{withFileTypes:true}).filter(e=>e.name.endsWith(suffix));
  if(!files.length||files.length>64)throw Error('主题数量应为 1 至 64');
  const rows=files.map(file=>{
    const key=file.name.slice(0,-suffix.length).replace(/([a-z0-9])([A-Z])/g,'$1-$2').toLowerCase();
    if(!file.isFile()||!/^[a-z0-9][a-z0-9-]{0,47}$/.test(key))throw Error('需要常规文件与合法的作品编号');
    const fd=fs.openSync(path.join(directory,file.name),fs.constants.O_RDONLY|(fs.constants.O_NOFOLLOW||0));
    try{
      const info=fs.fstatSync(fd);
      if(!info.isFile()||info.size<1||info.size>16384)throw Error(key+' 文件须在 16 KiB 以内');
      const data=Buffer.alloc(info.size);
      // Read only the checked byte count even if the source changes.
      if(fs.readSync(fd,data,0,data.length,0)!==data.length||fs.fstatSync(fd).size!==data.length)
        throw Error(key+' 读取中断');
      const raw=new TextDecoder('utf-8',{fatal:true}).decode(data);
      const theme=T.parse(raw);
      return [key,T.exportText(theme)];
    }finally{fs.closeSync(fd);}
  });
  rows.sort(([a],[b])=>a<b?-1:a>b?1:0);
  const text=JSON.stringify(rows,null,2)+'\n';
  T.catalog(text);
  return text;
}
module.exports=compile;
if(require.main===module){
  if(process.argv.length!==3)throw Error('请指定已审核的主题文件夹');
  process.stdout.write(compile(path.resolve(process.argv[2])));
}
