export interface SiteFile { id: string; name: string; /** "" = the top level; nested folders as "a/b". */ folder: string; url: string; size: number; type: string; at: number }
