const {deflateSync}=require('node:zlib');
const {PDFDocument,StandardFonts,degrees}=require('pdf-lib');
function crc32(bytes){let crc=0xffffffff;for(const byte of bytes){crc^=byte;for(let bit=0;bit<8;bit++)crc=(crc>>>1)^((crc&1)?0xedb88320:0);}return (crc^0xffffffff)>>>0;}
function png(width,height,pixel){
  const chunk=(name,data)=>{const type=Buffer.from(name),length=Buffer.alloc(4),crc=Buffer.alloc(4);length.writeUInt32BE(data.length);crc.writeUInt32BE(crc32(Buffer.concat([type,data])));return Buffer.concat([length,type,data,crc]);};
  const header=Buffer.alloc(13);header.writeUInt32BE(width,0);header.writeUInt32BE(height,4);header[8]=8;header[9]=6;
  const raw=Buffer.alloc((width*4+1)*height);for(let y=0;y<height;y++)for(let x=0;x<width;x++){const color=pixel(x,y);for(let channel=0;channel<4;channel++)raw[y*(width*4+1)+1+x*4+channel]=color[channel];}
  return Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]),chunk('IHDR',header),chunk('IDAT',deflateSync(raw)),chunk('IEND',Buffer.alloc(0))]);
}
async function createFixtures(){
  const logo=png(240,100,(x,y)=>x>=12&&x<88&&y>=12&&y<88?((y>30&&y<36)||(y>48&&y<54)||(y>66&&y<72))&&x>25&&x<75?[255,255,255,255]:[82,109,178,255]:[255,255,255,0]);
  const signature=png(360,90,(x,y)=>Math.abs(y-(45+18*Math.sin(x/19)+9*Math.sin(x/7)))<2&&x>9&&x<349?[40,55,85,255]:[255,255,255,0]);
  const image=png(480,300,(x,y)=>x>30&&x<450&&y>30&&y<270?(y>80&&y<88)||(y>132&&y<140)||(y>184&&y<192)?[82,109,178,255]:[241,244,250,255]:[255,255,255,255]);
  const pdf=await PDFDocument.create(),font=await pdf.embedFont(StandardFonts.Helvetica);
  pdf.addPage([420,300]).drawText('ANLAGE EINS',{x:30,y:230,size:22,font});
  const second=pdf.addPage([300,420]);second.drawText('ANLAGE ZWEI',{x:30,y:330,size:22,font});second.setRotation(degrees(90));
  return {logo,signature,image,pdf:Buffer.from(await pdf.save())};
}
function unzipStored(bytes){const data=Buffer.from(bytes),files=new Map();let offset=0;while(data.readUInt32LE(offset)===0x04034b50){if(data.readUInt16LE(offset+8)!==0)throw new Error('Unexpected ZIP compression');const size=data.readUInt32LE(offset+18),nameLength=data.readUInt16LE(offset+26),extra=data.readUInt16LE(offset+28),start=offset+30+nameLength+extra;files.set(data.subarray(offset+30,offset+30+nameLength).toString(),data.subarray(start,start+size));offset=start+size;}return files;}
module.exports={createFixtures,unzipStored};
