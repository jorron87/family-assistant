import {openSync,readSync,closeSync} from 'node:fs';

// Encrypted base64 records are ASCII. Never turn the whole append-only journal
// into one string: its size can exceed Node's string limit after ordinary use.
export function* journalLines(file,{chunkSize=65536,maxLineBytes=64*1024*1024}={}){
 const fd=openSync(file,'r'),buffer=Buffer.allocUnsafe(chunkSize);let tail='';
 try{
  let count;
  while((count=readSync(fd,buffer,0,buffer.length,null))>0){
   const text=tail+buffer.toString('utf8',0,count);let start=0,end;
   while((end=text.indexOf('\n',start))!==-1){if(end-start>maxLineBytes)throw Error('Catalogue transaction is too large; preserve for recovery.');yield text.slice(start,end);start=end+1;}
   tail=text.slice(start);if(tail.length>maxLineBytes)throw Error('Catalogue transaction is too large; preserve for recovery.');
  }
  if(tail)throw Error('Incomplete catalogue collection transaction; preserve for recovery.');
 }finally{closeSync(fd);}
}
