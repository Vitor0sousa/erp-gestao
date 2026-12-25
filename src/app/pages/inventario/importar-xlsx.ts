// Minimal OOXML reader for ordinary, unencrypted Excel workbooks.
export async function lerContados(file: File): Promise<Record<string,string>[]> {
 if(!file.name.toLowerCase().endsWith('.xlsx') || file.size>5_000_000) throw Error('Selecione um XLSX de até 5 MB.');
 const buf=await file.arrayBuffer(), v=new DataView(buf), bytes=new Uint8Array(buf), dec=new TextDecoder();
 let end=buf.byteLength-22; while(end>=Math.max(0,buf.byteLength-65557)&&v.getUint32(end,true)!==0x06054b50)end--;
 if(end<0||end<buf.byteLength-65557)throw Error('Arquivo ZIP inválido.');
 const entries=new Map<string,{offset:number,size:number,method:number,raw:number}>();
 let pos=v.getUint32(end+16,true);
 for(let i=0;i<v.getUint16(end+10,true);i++){
 if(v.getUint32(pos,true)!==0x02014b50)throw Error('Estrutura XLSX inválida.');
 const n=v.getUint16(pos+28,true), extra=v.getUint16(pos+30,true), comment=v.getUint16(pos+32,true);
 entries.set(dec.decode(bytes.slice(pos+46,pos+46+n)),{offset:v.getUint32(pos+42,true),size:v.getUint32(pos+20,true),method:v.getUint16(pos+10,true),raw:v.getUint32(pos+24,true)});
 pos+=46+n+extra+comment;
 }
 async function xml(name:string){
 const e=entries.get(name);if(!e||e.raw>10_000_000)throw Error('Parte XLSX ausente ou muito grande: '+name);
 const start=e.offset+30+v.getUint16(e.offset+26,true)+v.getUint16(e.offset+28,true);
 const data=bytes.slice(start,start+e.size);
 let raw:Uint8Array;
 if(e.method===0)raw=data;else if(e.method===8){
 const stream=new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
 const reader=stream.getReader();const chunks:Uint8Array[]=[];let total=0;
 while(true){const {done,value}=await reader.read();if(done)break;total+=value.length;if(total>10_000_000){await reader.cancel();throw Error('XLSX excede limite descompactado.');}chunks.push(value);}
 raw=new Uint8Array(total);let offset=0;for(const chunk of chunks){raw.set(chunk,offset);offset+=chunk.length;}
 }else throw Error('Compressão XLSX não suportada.');
 const doc=new DOMParser().parseFromString(dec.decode(raw),'application/xml');if(doc.querySelector('parsererror'))throw Error('XML inválido.');return doc;
 }
 const book=await xml('xl/workbook.xml'), rels=await xml('xl/_rels/workbook.xml.rels');
 const sheet=Array.from(book.getElementsByTagNameNS('*','sheet')).find(s=>s.getAttribute('name')==='Contados');
 if(!sheet)throw Error('A aba Contados é obrigatória.');
 const rid=sheet.getAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships','id');
 const target=Array.from(rels.getElementsByTagNameNS('*','Relationship')).find(r=>r.getAttribute('Id')===rid)?.getAttribute('Target');
 if(!target)throw Error('Aba Contados inválida.');
 const doc=await xml(target.startsWith('/')?target.slice(1):'xl/'+target);
 const shared=entries.has('xl/sharedStrings.xml')?Array.from((await xml('xl/sharedStrings.xml')).getElementsByTagNameNS('*','si')).map(s=>Array.from(s.getElementsByTagNameNS('*','t')).map(t=>t.textContent??'').join('')):[];
 const rows=Array.from(doc.getElementsByTagNameNS('*','row')).map(row=>{
 const cells:Record<string,string>={};for(const c of Array.from(row.getElementsByTagNameNS('*','c'))){
 const col=c.getAttribute('r')?.match(/^[A-Z]+/)?.[0];if(!col)continue;
 if(c.getElementsByTagNameNS('*','f').length)throw Error('Fórmulas não são aceitas na aba Contados.');
 const val=c.getElementsByTagNameNS('*','v')[0]?.textContent??'';
 cells[col]=c.getAttribute('t')==='s'?(shared[Number(val)]??''):c.getAttribute('t')==='inlineStr'?Array.from(c.getElementsByTagNameNS('*','t')).map(t=>t.textContent??'').join(''):val;
 }return cells;
 });
 const headers=rows.shift()??{};for(const key of ['produto_id','sku_interno','estoque_fisico_contado','estoque_erp_na_contagem','status_contagem'])if(!Object.values(headers).includes(key))throw Error('Coluna ausente: '+key);
 return rows.filter(r=>Object.values(r).some(Boolean)).map(r=>Object.fromEntries(Object.entries(headers).map(([col,key])=>[key,r[col]??''])));
}
