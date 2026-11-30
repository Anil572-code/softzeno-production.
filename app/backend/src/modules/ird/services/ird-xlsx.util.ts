import { deflateRawSync } from "node:zlib";
import { ANNEX5_FIELDS, ANNEX5_NOTES } from "./ird-standard-view.util";

// Minimal OOXML workbook writer. No formulas, macros, hyperlinks or external relationships.
// Export errors reject the complete report rather than truncate evidence.
const MAX_CELLS = 500_000;
const MAX_BYTES = 40 * 1024 * 1024;
const XML = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
const NS = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const PKG = 'http://schemas.openxmlformats.org/package/2006/relationships';
const moneyFields = new Set(['Amount','Discount','Taxable_Amount','Tax_Amount','Total_Amount','VAT_Refund_Amount (if any)']);
function escapeCell(s: string): string {
  if (s.length > 32767) throw Error('XLSX_CELL_LIMIT');
  for (const c of s) {
    const n = c.codePointAt(0)!;
    if (!(n===9 || n===10 || n===13 || (n>=32&&n<=0xd7ff)||(n>=0xe000&&n<=0xfffd)||(n>=0x10000&&n<=0x10ffff))) throw Error('XLSX_INVALID_CHARACTER');
  }
  // OOXML reserves _xHHHH_ escape sequences. Protect literal occurrences.
  return s.replace(/_x[0-9a-f]{4}_/gi,m=>'_x005F_'+m.slice(1)).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/\r/g,'&#13;');
}
function col(n:number):string { let s='';for(n++;n;n=Math.floor((n-1)/26))s=String.fromCharCode(65+(n-1)%26)+s;return s; }
function cell(ref:string,v:unknown,header:boolean,money:boolean):string {
  if(v==null)return '';
  if(typeof v==='boolean')return `<c r="${ref}" t="b"><v>${v?1:0}</v></c>`;
  if(typeof v==='number' && !Number.isFinite(v))throw Error('XLSX_INVALID_NUMBER');
  // Excel has 15 significant digits. Keep identifiers and arbitrary decimals as text.
  if(money && typeof v==='string' && /^-?(?:0|[1-9]\d{0,12})\.\d{2}$/.test(v))return `<c r="${ref}" s="2"><v>${v}</v></c>`;
  if(typeof v==='number' && Number.isSafeInteger(v) && Math.abs(v)<1e15)return `<c r="${ref}"><v>${v}</v></c>`;
  const s=typeof v==='object'?JSON.stringify(v):String(v);
  return `<c r="${ref}" t="inlineStr"${header?' s="1"':''}><is><t xml:space="preserve">${escapeCell(s)}</t></is></c>`;
}
const crcTable=Array.from({length:256},(_,n)=>{for(let i=0;i<8;i++)n=(n&1)?(0xedb88320^(n>>>1)):(n>>>1);return n>>>0;});
function crc32(data:Buffer):number {let c=0xffffffff;for(const b of data)c=crcTable[(c^b)&255]^(c>>>8);return (c^0xffffffff)>>>0;}
function zip(entries:Array<[string,string]>):Buffer {
  const local:Buffer[]=[],central:Buffer[]=[];let offset=0,total=0;
  for(const [name,xml] of entries){
    const n=Buffer.from(name),raw=Buffer.from(xml,'utf8');total+=raw.length;if(total>MAX_BYTES)throw Error('XLSX_SIZE_LIMIT');
    const packed=deflateRawSync(raw),crc=crc32(raw),a=Buffer.alloc(30),b=Buffer.alloc(46);
    a.writeUInt32LE(0x04034b50,0);a.writeUInt16LE(20,4);a.writeUInt16LE(8,8);a.writeUInt16LE(33,12);a.writeUInt32LE(crc,14);a.writeUInt32LE(packed.length,18);a.writeUInt32LE(raw.length,22);a.writeUInt16LE(n.length,26);
    b.writeUInt32LE(0x02014b50,0);b.writeUInt16LE(20,4);b.writeUInt16LE(20,6);b.writeUInt16LE(8,10);b.writeUInt16LE(33,14);b.writeUInt32LE(crc,16);b.writeUInt32LE(packed.length,20);b.writeUInt32LE(raw.length,24);b.writeUInt16LE(n.length,28);b.writeUInt32LE(offset,42);
    local.push(a,n,packed);central.push(b,n);offset+=a.length+n.length+packed.length;
  }
  const dir=Buffer.concat(central),end=Buffer.alloc(22);end.writeUInt32LE(0x06054b50,0);end.writeUInt16LE(entries.length,8);end.writeUInt16LE(entries.length,10);end.writeUInt32LE(dir.length,12);end.writeUInt32LE(offset,16);
  return Buffer.concat([...local,dir,end]);
}
export function fiscalReportXlsx(metadata:Record<string,unknown>,summary:Record<string,unknown>,records:Array<Record<string,unknown>>):Buffer {
  const annex=metadata.register==='ANNEX5_STANDARD_VIEW';
  const headers:string[]=annex?[...ANNEX5_FIELDS]:Array.from(new Set(records.flatMap(r=>Object.keys(r))));
  if(!headers.length)headers.push('recordType');
  let cells=0,bytes=0;
  const entries:Array<[string,string]>=[];
  function sheet(name:string,keys:readonly string[],rows:Iterable<readonly unknown[]>,isAnnex=false){
    if(keys.length>256)throw Error('XLSX_COLUMN_LIMIT');
    const chunks:string[]=[];let i=0;
    function row(values:readonly unknown[],header=false){
      i++;cells+=keys.length;if(cells>MAX_CELLS||i>100001)throw Error('XLSX_ROW_OR_CELL_LIMIT');
      const x=`<row r="${i}">${values.map((v,j)=>cell(col(j)+i,v,header,isAnnex&&moneyFields.has(keys[j]))).join('')}</row>`;
      bytes+=Buffer.byteLength(x);if(bytes>MAX_BYTES)throw Error('XLSX_SIZE_LIMIT');chunks.push(x);
    }
    row(keys,true);for(const r of rows)row(r);
    const range=`A1:${col(keys.length-1)}${i}`;
    entries.push([`xl/worksheets/${name}.xml`,`${XML}<worksheet xmlns="${NS}"><dimension ref="${range}"/><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><cols>${keys.map((k,j)=>`<col min="${j+1}" max="${j+1}" width="${Math.min(45,Math.max(14,k.length+3))}" customWidth="1"/>`).join('')}</cols><sheetData>${chunks.join('')}</sheetData><autoFilter ref="${range}"/></worksheet>`]);
  }
  function* flat(v:unknown,p=''):Generator<readonly unknown[]> {
    if(v!==null && typeof v==='object'){
      const e=Object.entries(v);if(!e.length)yield [p,JSON.stringify(v),'object'];
      for(const [k,x] of e)yield* flat(x,p+'/'+k.replace(/~/g,'~0').replace(/\//g,'~1'));
    }else yield [p,v,v===null?'null':typeof v];
  }
  function* data(){for(const r of records)yield headers.map(k=>r[k]);}
  sheet('records',headers,data(),annex);
  sheet('metadata',['Field (JSON pointer)','Value','Type'],flat(metadata));
  sheet('summary',['Field (JSON pointer)','Value','Type'],flat(summary));
  if(annex)sheet('notes',['Qualification — PREVIEW NOT CERTIFIED'],ANNEX5_NOTES.map(n=>[n]));
  const names=annex?['records','metadata','summary','notes']:['records','metadata','summary'];
  entries.push(['[Content_Types].xml',`${XML}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>${names.map(n=>`<Override PartName="/xl/worksheets/${n}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('')}</Types>`]);
  entries.push(['_rels/.rels',`${XML}<Relationships xmlns="${PKG}"><Relationship Id="rId1" Type="${REL}/officeDocument" Target="xl/workbook.xml"/></Relationships>`]);
  entries.push(['xl/workbook.xml',`${XML}<workbook xmlns="${NS}" xmlns:r="${REL}"><bookViews><workbookView/></bookViews><sheets>${names.map((n,i)=>`<sheet name="${n==='records'&&annex?'Annex 5 Preview':n}" sheetId="${i+1}" r:id="rId${i+1}"/>`).join('')}</sheets></workbook>`]);
  entries.push(['xl/_rels/workbook.xml.rels',`${XML}<Relationships xmlns="${PKG}">${names.map((n,i)=>`<Relationship Id="rId${i+1}" Type="${REL}/worksheet" Target="worksheets/${n}.xml"/>`).join('')}<Relationship Id="rIdStyles" Type="${REL}/styles" Target="styles.xml"/></Relationships>`]);
  entries.push(['xl/styles.xml',`${XML}<styleSheet xmlns="${NS}"><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><color rgb="FFFFFFFF"/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FF243C55"/><bgColor indexed="64"/></patternFill></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="3"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1"/><xf numFmtId="4" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`]);
  return zip(entries);
}
