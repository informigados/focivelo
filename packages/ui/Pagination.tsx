import { ChevronLeft, ChevronRight } from 'lucide-react';
import type { Strings } from '../i18n';

export function Pagination({ page, pages, change, t, size, changeSize }: {
  page: number; pages: number; change: (page: number) => void; t: Strings;
  size?: number; changeSize?: (size: number) => void;
}) {
  if (pages <= 1 && !changeSize) return null;
  return <div className="pagination">
    {changeSize && <label>{t.rowsPerPage}<select value={size} onChange={event => changeSize(Number(event.currentTarget.value))}>
      {[10, 20, 50].map(value => <option key={value} value={value}>{value}</option>)}
    </select></label>}
    <div className="pagination-controls">
      <button type="button" className="icon-button" disabled={page === 0} aria-label={t.previousPage}
        onClick={() => change(page - 1)}><ChevronLeft size={17} aria-hidden="true" /></button>
      <span role="status">{t.pageLocation.replace('{page}', String(page + 1)).replace('{total}', String(pages))}</span>
      <button type="button" className="icon-button" disabled={page + 1 >= pages} aria-label={t.nextPage}
        onClick={() => change(page + 1)}><ChevronRight size={17} aria-hidden="true" /></button>
    </div>
  </div>;
}
