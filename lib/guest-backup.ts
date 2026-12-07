import {readGuestStore,type GuestStore} from './guest.ts';
// Guest backups: the whole guest store, encrypted with a passphrase the person chooses, so a backup file
// copied off the phone (Downloads, Drive, email) is unreadable without it. AES-256-GCM with a key derived
// by PBKDF2-SHA-256. The passphrase is never saved anywhere.
export const BACKUP_ITERATIONS=310000,MIN_PASSPHRASE=8;
type BackupFile={format:'twmg-backup';version:1;kdf:'PBKDF2-SHA-256';iterations:number;salt:string;iv:string;data:string};
const b64=(u:Uint8Array)=>{let s='';for(let i=0;i<u.length;i+=0x8000)s+=String.fromCharCode(...u.subarray(i,i+0x8000));return btoa(s)};
const unb64=(s:string)=>Uint8Array.from(atob(s),c=>c.charCodeAt(0));
async function keyFor(passphrase:string,salt:Uint8Array,iterations:number){
 const base=await crypto.subtle.importKey('raw',new TextEncoder().encode(passphrase),'PBKDF2',false,['deriveKey']);
 return crypto.subtle.deriveKey({name:'PBKDF2',hash:'SHA-256',salt:salt as BufferSource,iterations},base,{name:'AES-GCM',length:256},false,['encrypt','decrypt']);
}
export async function encryptBackup(store:GuestStore,passphrase:string):Promise<string>{
 if(passphrase.length<MIN_PASSPHRASE)throw Error(`Use a passphrase of at least ${MIN_PASSPHRASE} characters.`);
 const salt=crypto.getRandomValues(new Uint8Array(16)),iv=crypto.getRandomValues(new Uint8Array(12));
 const key=await keyFor(passphrase,salt,BACKUP_ITERATIONS);
 const data=new Uint8Array(await crypto.subtle.encrypt({name:'AES-GCM',iv},key,new TextEncoder().encode(JSON.stringify(store))));
 const file:BackupFile={format:'twmg-backup',version:1,kdf:'PBKDF2-SHA-256',iterations:BACKUP_ITERATIONS,salt:b64(salt),iv:b64(iv),data:b64(data)};
 return JSON.stringify(file);
}
export async function decryptBackup(text:string,passphrase:string):Promise<GuestStore>{
 let file:BackupFile;
 try{file=JSON.parse(text)}catch{throw Error('This is not a TWMG backup file.')}
 if(file?.format!=='twmg-backup'||file.version!==1||file.kdf!=='PBKDF2-SHA-256'||typeof file.data!=='string'||!Number.isInteger(file.iterations)||file.iterations<100000||file.iterations>5000000)throw Error('This is not a TWMG backup file.');
 let plain:ArrayBuffer;
 try{plain=await crypto.subtle.decrypt({name:'AES-GCM',iv:unb64(file.iv) as BufferSource},await keyFor(passphrase,unb64(file.salt),file.iterations),unb64(file.data) as BufferSource)}
 catch{throw Error('Wrong passphrase, or the backup file is damaged.')}
 const store=readGuestStore(JSON.parse(new TextDecoder().decode(plain)));
 if(!store)throw Error('This backup could not be read.');
 return store;
}
export const backupFileName=(today:string)=>`twmg-backup-${today}.twmg`;
