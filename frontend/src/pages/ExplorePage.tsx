import { useQuery } from '@tanstack/react-query';
import {
  Activity,
  Award,
  ExternalLink,
  Filter,
  GitBranch,
  Search,
  Sparkles,
  Tag,
} from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { catalogApi } from '../api/client';
import { CuratedBadge, LicenseBadge, RiskBadge } from '../components/Badges';
import { useI18n } from '../i18n';
import type { RiskLevel } from '../types/api';

export function ExplorePage() {
  const { t, categoryLabel } = useI18n();
  const [searchInput, setSearchInput] = useState('');
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState('');
  const [tag, setTag] = useState('');
  const [license, setLicense] = useState('');
  const [maxRisk, setMaxRisk] = useState<RiskLevel | ''>('');
  const [curatedOnly, setCuratedOnly] = useState(false);
  const [sort, setSort] = useState('popular');
  const [page, setPage] = useState(1);

  const categoriesQ = useQuery({
    queryKey: ['categories'],
    queryFn: () => catalogApi.categories(),
  });

  const tagsQ = useQuery({
    queryKey: ['tags'],
    queryFn: () => catalogApi.tags(),
  });

  const catalogQ = useQuery({
    queryKey: ['catalog', { query, category, tag, license, maxRisk, curatedOnly, sort, page }],
    queryFn: () =>
      catalogApi.search({
        q: query || undefined,
        category: category || undefined,
        tag: tag || undefined,
        license: license || undefined,
        max_risk: maxRisk || undefined,
        curated_only: curatedOnly,
        sort,
        page,
        limit: 12,
      }),
  });

  const handleSearch = (e: React.FormEvent) => {
    e.preventDefault();
    setQuery(searchInput.trim());
    setPage(1);
  };

  const resetFilters = () => {
    setSearchInput('');
    setQuery('');
    setCategory('');
    setTag('');
    setLicense('');
    setMaxRisk('');
    setCuratedOnly(false);
    setSort('popular');
    setPage(1);
  };

  const totalPages = Math.max(1, Math.ceil((catalogQ.data?.total ?? 0) / 12));

  return (
    <div className="space-y-6">
      {/* Hero Banner */}
      <section className="relative overflow-hidden rounded-2xl border border-slate-200 bg-slate-900 px-6 py-8 text-white shadow-sm sm:px-8">
        <div className="max-w-3xl space-y-3">
          <div className="inline-flex items-center gap-1.5 rounded-full bg-sky-500/15 px-3 py-1 text-xs font-medium text-sky-300 ring-1 ring-sky-400/30">
            <Sparkles className="h-3.5 w-3.5" />
            {t('explore.pill')}
          </div>
          <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">{t('explore.heroTitle')}</h1>
          <p className="text-sm leading-relaxed text-slate-300">{t('explore.heroDesc')}</p>
        </div>

        <form onSubmit={handleSearch} className="mt-6 flex flex-col gap-2.5 sm:flex-row">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder={t('explore.searchPlaceholder')}
              className="w-full rounded-xl border border-slate-700 bg-slate-800/90 py-2.5 pl-10 pr-4 text-sm text-white placeholder-slate-400 focus:border-sky-400 focus:outline-none focus:ring-2 focus:ring-sky-400/30"
            />
          </div>
          <button
            type="submit"
            className="rounded-xl bg-sky-500 px-5 py-2.5 text-sm font-semibold text-slate-950 transition hover:bg-sky-400"
          >
            {t('explore.searchBtn')}
          </button>
        </form>
      </section>

      {/* Filter Bar */}
      <section className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-slate-500">
            <Filter className="h-3.5 w-3.5" />
            {t('explore.filters')}
          </div>

          <select
            aria-label={t('explore.allCategories')}
            value={category}
            onChange={(e) => {
              setCategory(e.target.value);
              setPage(1);
            }}
            className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-medium text-slate-700"
          >
            <option value="">{t('explore.allCategories')}</option>
            {categoriesQ.data?.items.map((c) => (
              <option key={c.id} value={c.slug}>
                {categoryLabel(c.slug, c.name)} ({c.skill_count})
              </option>
            ))}
          </select>

          <select
            aria-label={t('explore.anyRisk')}
            value={maxRisk}
            onChange={(e) => {
              setMaxRisk(e.target.value as RiskLevel | '');
              setPage(1);
            }}
            className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-medium text-slate-700"
          >
            <option value="">{t('explore.anyRisk')}</option>
            <option value="low">{t('explore.lowRiskOnly')}</option>
            <option value="medium">{t('explore.upToMedium')}</option>
            <option value="high">{t('explore.upToHigh')}</option>
          </select>

          <select
            aria-label={t('explore.allLicenses')}
            value={license}
            onChange={(e) => {
              setLicense(e.target.value);
              setPage(1);
            }}
            className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-medium text-slate-700"
          >
            <option value="">{t('explore.allLicenses')}</option>
            <option value="MIT">MIT</option>
            <option value="Apache-2.0">Apache-2.0</option>
            <option value="BSD-3-Clause">BSD-3-Clause</option>
            <option value="ISC">ISC</option>
          </select>

          <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-medium text-slate-700">
            <input
              type="checkbox"
              checked={curatedOnly}
              onChange={(e) => {
                setCuratedOnly(e.target.checked);
                setPage(1);
              }}
              className="rounded border-slate-300 text-indigo-600"
            />
            <Award className="h-3.5 w-3.5 text-indigo-600" />
            {t('explore.curatedOnly')}
          </label>

          <div className="ml-auto flex items-center gap-2">
            <select
              aria-label="Sort"
              value={sort}
              onChange={(e) => setSort(e.target.value)}
              className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700"
            >
              <option value="popular">{t('explore.sortPopular')}</option>
              <option value="relevance">{t('explore.sortRelevance')}</option>
              <option value="updated">{t('explore.sortUpdated')}</option>
              <option value="newest">{t('explore.sortNewest')}</option>
            </select>

            {(query || category || tag || license || maxRisk || curatedOnly) && (
              <button
                type="button"
                onClick={resetFilters}
                className="rounded-lg px-2.5 py-1.5 text-xs font-medium text-slate-500 hover:bg-slate-100 hover:text-slate-800"
              >
                {t('common.reset')}
              </button>
            )}
          </div>
        </div>

        {/* Popular Tags */}
        {tagsQ.data && tagsQ.data.items.length > 0 && (
          <div className="mt-3 flex flex-wrap items-center gap-1.5 border-t border-slate-100 pt-3">
            <Tag className="h-3.5 w-3.5 text-slate-400" />
            {tagsQ.data.items.slice(0, 14).map((item) => {
              const active = tag === item.tag;
              return (
                <button
                  key={item.tag}
                  type="button"
                  onClick={() => {
                    setTag(active ? '' : item.tag);
                    setPage(1);
                  }}
                  className={`rounded-full px-2.5 py-0.5 text-xs font-medium transition ${
                    active
                      ? 'bg-slate-900 text-white'
                      : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                  }`}
                >
                  #{item.tag}
                </button>
              );
            })}
          </div>
        )}
      </section>

      {/* Results Header */}
      <div className="flex items-center justify-between text-xs text-slate-500">
        <div>
          {t('explore.showing', {
            shown: catalogQ.data?.items.length ?? 0,
            total: catalogQ.data?.total ?? 0,
          })}
        </div>
        {query && (
          <div>
            {t('explore.ftsQuery')}{' '}
            <code className="rounded bg-slate-200/70 px-1.5 py-0.5 text-slate-800">{query}</code>
          </div>
        )}
      </div>

      {/* Skill Cards Grid */}
      {catalogQ.isLoading ? (
        <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
          {[1, 2, 3, 4, 5, 6].map((n) => (
            <div key={n} className="h-52 animate-pulse rounded-xl border border-slate-200 bg-white p-5" />
          ))}
        </div>
      ) : catalogQ.isError ? (
        <div className="rounded-xl border border-rose-200 bg-rose-50 p-6 text-sm text-rose-700">
          {t('explore.loadError', { msg: (catalogQ.error as Error).message })}
        </div>
      ) : catalogQ.data && catalogQ.data.items.length === 0 ? (
        <div className="rounded-xl border border-slate-200 bg-white p-12 text-center">
          <div className="text-base font-semibold text-slate-800">{t('explore.emptyTitle')}</div>
          <p className="mt-1 text-sm text-slate-500">{t('explore.emptyDesc')}</p>
          <button
            type="button"
            onClick={resetFilters}
            className="mt-4 rounded-lg bg-slate-900 px-4 py-2 text-xs font-medium text-white hover:bg-slate-800"
          >
            {t('explore.clearFilters')}
          </button>
        </div>
      ) : (
        <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
          {catalogQ.data?.items.map((skill) => (
            <div
              key={skill.id}
              className="group flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-5 shadow-xs transition hover:border-slate-300 hover:shadow-md"
            >
              <div>
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <Link
                      to={`/skills/${skill.slug}`}
                      className="block truncate text-base font-bold text-slate-900 group-hover:text-indigo-700"
                    >
                      {skill.name}
                    </Link>
                    <div className="mt-0.5 flex items-center gap-2 font-mono text-xs text-slate-500">
                      <span className="truncate">{skill.slug}</span>
                      <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[11px] font-semibold text-slate-700">
                        v{skill.latest_version}
                      </span>
                    </div>
                  </div>
                  {skill.is_curated && <CuratedBadge />}
                </div>

                <p className="mt-3 line-clamp-3 text-sm leading-relaxed text-slate-600">
                  {skill.summary}
                </p>

                <div className="mt-4 flex flex-wrap items-center gap-1.5">
                  <RiskBadge risk={skill.risk_level} score={skill.security_score} />
                  <LicenseBadge spdx={skill.license_spdx} />
                  {skill.category && (
                    <span className="rounded-md bg-slate-100 px-2 py-0.5 text-xs text-slate-600">
                      {categoryLabel(skill.category.slug, skill.category.name)}
                    </span>
                  )}
                </div>

                {skill.tags.length > 0 && (
                  <div className="mt-3 flex flex-wrap gap-1">
                    {skill.tags.slice(0, 4).map((tg) => (
                      <span
                        key={tg}
                        className="rounded bg-slate-50 px-1.5 py-0.5 font-mono text-[11px] text-slate-500 ring-1 ring-slate-200/80"
                      >
                        #{tg}
                      </span>
                    ))}
                  </div>
                )}
              </div>

              <div className="mt-5 flex items-center justify-between border-t border-slate-100 pt-3 text-xs text-slate-500">
                <a
                  href={skill.source.github_url}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex max-w-[65%] items-center gap-1 truncate hover:text-slate-800"
                >
                  <GitBranch className="h-3.5 w-3.5 shrink-0" />
                  <span className="truncate">
                    {skill.source.github_owner}/{skill.source.github_repo}
                  </span>
                  <ExternalLink className="h-3 w-3 shrink-0 opacity-60" />
                </a>
                <span
                  className="inline-flex items-center gap-1 font-mono"
                  title={t('explore.apiFetchesTooltip')}
                >
                  <Activity className="h-3.5 w-3.5 text-slate-400" />
                  {skill.stats.api_fetch_count}
                </span>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Pagination */}
      {totalPages > 1 && (
        <div className="flex items-center justify-center gap-2 pt-2">
          <button
            type="button"
            disabled={page <= 1}
            onClick={() => setPage((p) => p - 1)}
            className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 disabled:opacity-40"
          >
            {t('common.previous')}
          </button>
          <span className="text-xs text-slate-600">
            {t('common.pageOf', { page, total: totalPages })}
          </span>
          <button
            type="button"
            disabled={page >= totalPages}
            onClick={() => setPage((p) => p + 1)}
            className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 disabled:opacity-40"
          >
            {t('common.next')}
          </button>
        </div>
      )}
    </div>
  );
}
