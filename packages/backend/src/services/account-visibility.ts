import { TRANSACTION_TRANSFER_NATURE } from '@bt/shared/types';
import { requestContext } from '@common/request-context';
import { connection } from '@models/connection';
import { QueryTypes } from 'sequelize';

type Named = { id: string; name: string };
type VisibilitySources = {
  accounts: (Named & { institution: string | null; excludeFromStats: boolean })[];
  reporting: (Named & { nativeIds: string[] })[];
  portfolios: Named[];
  hidden: string[];
};
export interface AccountVisibility {
  hiddenAccountIds: string[];
  hiddenFinanceAccountIds: string[];
  hiddenPortfolioIds: string[];
}

const suffix = (name: string) => name.match(/(?:^|\D)(\d{3,4})\)?\s*(?:— broker records)?$/i)?.[1];
const key = (name: string) =>
  name
    .toLowerCase()
    .replace(/fidelitly/g, 'fidelity')
    .replace(/broker records/g, '')
    .replace(/\binvestments?\b/g, 'invest')
    .replace(/\b(?:brokerage|individual|account)\b/g, '')
    .replace(/[^a-z]/g, '');

/**
 * Dashboard visibility is separate from access grants, sync, archives, and net-worth inclusion.
 * Imported portfolio names can have a broker suffix while the bank uses the owner's name.
 * Never infer identity from a suffix alone or hide a second account on an ambiguous match.
 */
export function resolveAccountVisibility({
  accounts,
  reporting,
  portfolios,
  hidden,
}: VisibilitySources): AccountVisibility {
  const accountIds = new Set(accounts.filter((a) => a.excludeFromStats).map((a) => a.id));
  const financeIds = new Set<string>();
  const portfolioIds = new Set(hidden);
  for (const p of portfolios) {
    const mask = suffix(p.name);
    const title = key(p.name);
    if (!title) continue;
    const sources = reporting.filter(
      (f) => key(f.name) === title && (!mask || !suffix(f.name) || suffix(f.name) === mask),
    );
    const source =
      sources.length === 1 && portfolios.filter((other) => key(other.name) === title).length === 1
        ? sources[0]
        : undefined;
    const links = source?.nativeIds ?? [];
    const matches = accounts.filter((a) => {
      if (links.length) return links.includes(a.id);
      if (mask && suffix(a.name) && mask !== suffix(a.name)) return false;
      if (title === key(a.name)) return true;
      const institution = a.institution && key(a.institution);
      return (
        mask &&
        suffix(a.name) === mask &&
        institution &&
        title.startsWith(institution) &&
        portfolios.filter((other) => suffix(other.name) === mask && key(other.name).startsWith(institution)).length ===
          1
      );
    });
    const linked = links.length || matches.length === 1 ? matches : [];
    if (linked.length && linked.every((a) => a.excludeFromStats)) portfolioIds.add(p.id);
    if (!portfolioIds.has(p.id)) continue;
    if (source) financeIds.add(source.id);
    for (const account of linked) accountIds.add(account.id);
  }
  for (const row of reporting) {
    if (row.nativeIds.length && row.nativeIds.every((id) => accountIds.has(id))) financeIds.add(row.id);
  }
  return {
    hiddenAccountIds: [...accountIds],
    hiddenFinanceAccountIds: [...financeIds],
    hiddenPortfolioIds: [...portfolioIds],
  };
}

// One owner-scoped statement. Project identifiers and labels only, never balances or provider credentials.
const loadVisibility = async (userId: number) => {
  const [sources]: VisibilitySources[] = await connection.sequelize.query(
    `SELECT
      COALESCE((SELECT settings->'ui'->'hiddenPortfolioIds' FROM "UserSettings" WHERE "userId"=:userId),'[]') AS hidden,
      COALESCE((SELECT json_agg(p) FROM (SELECT id,name FROM "Portfolios" WHERE "userId"=:userId AND "deletedAt" IS NULL) p),'[]') AS portfolios,
      COALESCE((SELECT json_agg(a) FROM (SELECT id,name,"excludeFromStats","externalData"->>'institutionName' AS institution
        FROM "Accounts" WHERE "userId"=:userId AND "accountCategory" IN ('investment','crypto')) a),'[]') AS accounts,
      COALESCE((SELECT json_agg(f) FROM (SELECT p.id,p.name, ARRAY(
        SELECT "nativeAccountId" FROM "PersonalFinanceAccountLinks" WHERE "userId"=:userId AND "accountId"=p.id
        UNION SELECT p."nativeAccountId" WHERE p."nativeAccountId" IS NOT NULL) AS "nativeIds"
        FROM "PersonalFinanceAccounts" p WHERE p."userId"=:userId AND p."balanceKind"='asset'
        AND p."categoryId" IN ('investment','investments','retirement','crypto')) f),'[]') AS reporting`,
    { replacements: { userId }, type: QueryTypes.SELECT, logging: false },
  );
  return resolveAccountVisibility(sources!);
};

/** A visible checking account can be the other side of a hidden portfolio's funding. */
export async function visibleFundingRows<T extends { accountId: string; id: string; transferNature: string }>(
  userId: number,
  rows: T[],
  visibility: AccountVisibility,
) {
  const { hiddenAccountIds, hiddenPortfolioIds } = visibility;
  const visible = rows.filter((row) => !hiddenAccountIds.includes(row.accountId));
  if (!hiddenPortfolioIds.length) return visible;
  const ids = visible
    .filter((row) => row.transferNature === TRANSACTION_TRANSFER_NATURE.transfer_to_portfolio)
    .map((row) => row.id);
  if (!ids.length) return visible;
  const hiddenTransfers: { transactionId: string }[] = await connection.sequelize.query(
    'SELECT "transactionId" FROM "PortfolioTransfers" WHERE "userId"=:userId AND "transactionId" IN (:ids) AND ("toPortfolioId" IN (:hiddenPortfolioIds) OR "fromPortfolioId" IN (:hiddenPortfolioIds))',
    { type: QueryTypes.SELECT, replacements: { userId, ids, hiddenPortfolioIds }, logging: false },
  );
  const omit = new Set(hiddenTransfers.map((row) => row.transactionId));
  return visible.filter((row) => !omit.has(row.id));
}

// Never retain one request's preferences across subsequent requests or across users.
const byRequest = new WeakMap<object, Map<number, Promise<AccountVisibility>>>();
export function getAccountVisibility(userId: number): Promise<AccountVisibility> {
  const context = requestContext.getContext();
  if (!context) return loadVisibility(userId);
  const values = byRequest.get(context) ?? new Map<number, Promise<AccountVisibility>>();
  byRequest.set(context, values);
  const result = values.get(userId) ?? loadVisibility(userId);
  values.set(userId, result);
  return result;
}
