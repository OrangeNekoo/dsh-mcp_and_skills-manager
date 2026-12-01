// 读取 Electron .asar 归档（只读）：列出或提取文件
// 用法: node tools/asar-read.js <asar路径> list [前缀]  |  <asar路径> get <内部路径> [输出文件]
const fs = require('fs');
const path = require('path');

const asar = process.argv[2];
const cmd = process.argv[3];
const arg = process.argv[4];

const fd = fs.openSync(asar, 'r');
const sizeBuf = Buffer.alloc(8);
fs.readSync(fd, sizeBuf, 0, 8, 0);
const headerSize = sizeBuf.readUInt32LE(4); // pickle: 4字节payload大小 + 4字节header size

const headerBuf = Buffer.alloc(headerSize);
fs.readSync(fd, headerBuf, 0, headerSize, 8);
const jsonLen = headerBuf.readInt32LE(4);
const header = JSON.parse(headerBuf.slice(8, 8 + jsonLen).toString('utf8'));

const dataOffset = 8 + headerSize;

function walk(node, prefix, out) {
  if (!node.files) return;
  for (const [name, child] of Object.entries(node.files)) {
    const p = prefix ? prefix + '/' + name : name;
    if (child.files) walk(child, p, out);
    else out.push({ path: p, size: child.size, offset: Number(child.offset), unpacked: !!child.unpacked });
  }
}

const files = [];
walk(header, '', files);

if (cmd === 'list') {
  const filter = arg || '';
  for (const f of files) {
    if (f.path.startsWith(filter)) console.log(f.path + (f.unpacked ? '  [unpacked]' : ''));
  }
} else if (cmd === 'get') {
  const target = files.find((f) => f.path === arg);
  if (!target) {
    console.error('not found: ' + arg);
    process.exit(1);
  }
  const outFile = process.argv[5];
  if (target.unpacked) {
    console.error('unpacked member, read from app.asar.unpacked/' + target.path);
    process.exit(2);
  }
  const buf = Buffer.alloc(target.size);
  fs.readSync(fd, buf, 0, target.size, dataOffset + target.offset);
  if (outFile) {
    fs.mkdirSync(path.dirname(outFile), { recursive: true });
    fs.writeFileSync(outFile, buf);
    console.error('wrote ' + outFile + ' (' + target.size + ' bytes)');
  } else {
    process.stdout.write(buf);
  }
} else {
  console.error('usage: node asar-read.js <asar> list [prefix] | get <path> [outfile]');
  process.exit(1);
}
