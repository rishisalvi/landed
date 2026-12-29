import { ashby } from './ashby';
import { generic } from './generic';
import { greenhouse } from './greenhouse';
import { workday } from './workday';
import type { Adapter } from './types';

// Most specific first; generic always matches.
const ADAPTERS: Adapter[] = [greenhouse, ashby, workday, generic];

export const adapterFor = (url: URL, doc: Document): Adapter => ADAPTERS.find((a) => a.matches(url, doc))!;
