declare module "gifsicle-wasm-browser" {
  export interface GifsicleFile {
    name: string;
    arrayBuffer: () => Promise<ArrayBuffer>;
  }

  export interface GifsicleInput {
    file: File | GifsicleFile;
    name: string;
  }

  export interface GifsicleResult {
    name: string;
    arrayBuffer: () => Promise<ArrayBuffer>;
  }

  export interface GifsicleRunOptions {
    input: GifsicleInput[];
    command: string[];
  }

  export function run(options: GifsicleRunOptions): Promise<GifsicleResult[]>;
}