declare module "heic2any" {
  type HeicOptions = {
    blob: Blob;
    toType?: "image/jpeg" | "image/png" | "image/gif";
    quality?: number;
    multiple?: boolean;
  };

  export default function heic2any(options: HeicOptions): Promise<Blob | Blob[]>;
}
