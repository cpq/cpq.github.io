// Return a hex dump of binary data (Uint8Array), 16 bytes per line, in the
// same format as "hexdump -C"
export function hexDump(data) {
  const lines = [];
  for (let i = 0; i < data.length; i += 16) {
    let hex = "";
    let text = "";
    for (let j = 0; j < 16; j++) {
      const byte = data[i + j]; // Undefined after the end of data
      hex += byte === undefined ? "   " : `${byte.toString(16).padStart(2, "0")} `;
      if (j === 7) hex += " ";
      if (byte !== undefined) text += byte > 31 && byte < 127 ? String.fromCharCode(byte) : ".";
    }
    lines.push(`${i.toString(16).padStart(8, "0")}  ${hex} |${text}|`);
  }
  return lines.join("\n");
}
