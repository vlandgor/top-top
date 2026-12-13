// level packs are bundled into the lab as text (build.mjs loads .txt files as strings)
declare module "*.txt" { const text: string; export default text; }
