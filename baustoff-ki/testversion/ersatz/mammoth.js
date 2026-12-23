import m from '../../node_modules/mammoth/mammoth.browser.js';
const ab = ({ buffer }) => ({ arrayBuffer: new Uint8Array(buffer).buffer });
export default { convertToHtml: (o) => m.convertToHtml(ab(o)), extractRawText: (o) => m.extractRawText(ab(o)) };
