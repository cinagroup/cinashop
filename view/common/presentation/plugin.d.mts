export function createPresentationPlugin(directory: string): {
  name: string;
  enforce: 'pre';
  transform(code: string, id: string): {code: string; map: {mappings: string; sources: string[]; names: string[]; version: number}} | undefined;
};
export function shopColors(): { postcssPlugin: string };
