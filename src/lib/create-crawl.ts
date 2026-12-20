import type { CrawlCreateResponse } from '../api/types';

/**
 * Where NewCrawlPage navigates after a successful create (P2-10): straight
 * to the crawl from the create response — never a blind timer. A duplicate
 * create navigates to the existing crawl with a notice for the detail page.
 */
export type CreateNavigation =
  | { to: string; state?: { notice: string } }
  | { error: string };

export function resolveCreateNavigation(created: CrawlCreateResponse): CreateNavigation {
  const targetId = created.is_duplicate ? created.existing_crawl_id ?? created.crawl_id : created.crawl_id;
  if (!targetId) return { error: 'The API created the crawl but returned no crawl id.' };
  if (created.is_duplicate) {
    return {
      to: `/crawls/${encodeURIComponent(targetId)}`,
      state: { notice: 'A crawl for this request already exists — showing the existing crawl.' },
    };
  }
  return { to: `/crawls/${encodeURIComponent(targetId)}` };
}
