type JsonRecord = Record<string, unknown>;

export type TmdbMediaType = 'movie' | 'tv';

export interface TmdbCatalogItem {
  externalId: string;
  mediaType: TmdbMediaType;
  title: string;
  originalTitle: string;
  overview: string;
  releaseDate: string;
  posterPath: string;
  backdropPath: string;
  popularity: number | null;
  voteAverage: number | null;
  voteCount: number;
  adult: boolean;
  metadataPayload: JsonRecord;
}

export interface TmdbSearchOptions {
  query: string;
  mediaType: TmdbMediaType;
  language: string;
  page: number;
  accessToken: string;
  fetchImpl?: typeof fetch;
}

export interface TmdbSearchResult {
  page: number;
  totalPages: number;
  totalResults: number;
  items: TmdbCatalogItem[];
}

function asRecord(value: unknown): JsonRecord {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? value as JsonRecord
    : {};
}

function asText(value: unknown, maxLength = 5000): string {
  if (typeof value !== 'string' && typeof value !== 'number') return '';
  return String(value).trim().slice(0, maxLength);
}

function asNumber(value: unknown): number | null {
  const parsed = typeof value === 'number' ? value : typeof value === 'string' ? Number(value) : NaN;
  return Number.isFinite(parsed) ? parsed : null;
}

function normalizeResult(value: unknown, mediaType: TmdbMediaType): TmdbCatalogItem | null {
  const record = asRecord(value);
  const externalId = asText(record.id, 32);
  const title = asText(mediaType === 'movie' ? record.title : record.name, 500);
  if (!/^\d+$/.test(externalId) || !title) return null;

  const voteCount = asNumber(record.vote_count);
  return {
    externalId,
    mediaType,
    title,
    originalTitle: asText(mediaType === 'movie' ? record.original_title : record.original_name, 500),
    overview: asText(record.overview, 5000),
    releaseDate: asText(mediaType === 'movie' ? record.release_date : record.first_air_date, 32),
    posterPath: asText(record.poster_path, 500),
    backdropPath: asText(record.backdrop_path, 500),
    popularity: asNumber(record.popularity),
    voteAverage: asNumber(record.vote_average),
    voteCount: voteCount === null ? 0 : Math.max(0, Math.trunc(voteCount)),
    adult: record.adult === true,
    metadataPayload: record,
  };
}

function upstreamError(status: number): Error {
  if (status === 401 || status === 403) return new Error('TMDB_AUTH_FAILED');
  if (status === 429) return new Error('TMDB_RATE_LIMITED');
  if (status >= 500) return new Error('TMDB_UPSTREAM_UNAVAILABLE');
  return new Error('TMDB_REQUEST_REJECTED');
}

export async function searchTmdbCatalog(options: TmdbSearchOptions): Promise<TmdbSearchResult> {
  if (!options.accessToken.trim()) throw new Error('TMDB_CREDENTIAL_MISSING');
  if (options.query.trim().length < 2 || options.query.trim().length > 120) {
    throw new Error('INVALID_TMDB_SEARCH_QUERY');
  }
  if (!Number.isInteger(options.page) || options.page < 1 || options.page > 50) {
    throw new Error('INVALID_TMDB_PAGE');
  }
  if (!/^[a-z]{2}(?:-[A-Z]{2})?$/.test(options.language)) {
    throw new Error('INVALID_TMDB_LANGUAGE');
  }

  const endpoint = options.mediaType === 'movie' ? 'movie' : 'tv';
  const url = new URL('https://api.themoviedb.org/3/search/' + endpoint);
  url.searchParams.set('query', options.query.trim());
  url.searchParams.set('include_adult', 'false');
  url.searchParams.set('language', options.language);
  url.searchParams.set('page', String(options.page));

  const fetchImpl = options.fetchImpl ?? fetch;
  let response: Response;
  try {
    response = await fetchImpl(url, {
      method: 'GET',
      headers: {
        Authorization: 'Bearer ' + options.accessToken.trim(),
        Accept: 'application/json',
      },
      signal: AbortSignal.timeout(12_000),
    });
  } catch (error) {
    if (error instanceof Error && error.name === 'TimeoutError') {
      throw new Error('TMDB_REQUEST_TIMEOUT');
    }
    throw new Error('TMDB_NETWORK_UNAVAILABLE');
  }

  if (!response.ok) throw upstreamError(response.status);

  let payload: JsonRecord;
  try {
    payload = asRecord(await response.json());
  } catch {
    throw new Error('TMDB_INVALID_RESPONSE');
  }
  if (!Array.isArray(payload.results)) throw new Error('TMDB_INVALID_RESPONSE');

  const items = payload.results
    .map((item) => normalizeResult(item, options.mediaType))
    .filter((item): item is TmdbCatalogItem => item !== null && !item.adult)
    .slice(0, 20);

  const page = asNumber(payload.page) ?? options.page;
  const totalPages = asNumber(payload.total_pages) ?? 0;
  const totalResults = asNumber(payload.total_results) ?? items.length;

  return {
    page: Math.max(1, Math.trunc(page)),
    totalPages: Math.max(0, Math.trunc(totalPages)),
    totalResults: Math.max(0, Math.trunc(totalResults)),
    items,
  };
}
