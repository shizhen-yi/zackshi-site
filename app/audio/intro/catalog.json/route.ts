import {readdir} from 'node:fs/promises';
import {join} from 'node:path';
import {INTRO_RECORDINGS} from '@/world/adventure/intro-recordings';

export const dynamic='force-static';

export async function GET(){
  const entries=await readdir(join(process.cwd(),'public','audio','intro'),{withFileTypes:true})
    .catch((error:NodeJS.ErrnoException)=>{
      if(error.code==='ENOENT')return [];
      throw error;
    });
  const names=new Set(entries.filter(entry=>entry.isFile()).map(entry=>entry.name));
  return Response.json(INTRO_RECORDINGS.filter(id=>names.has(id+'.mp3')));
}
