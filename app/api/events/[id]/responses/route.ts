import { FOODS } from "@/lib/places";
import {
  accountOf,
  canManage,
  cleanLine,
  EVENT_ID_PATTERN,
  fail,
  handleError,
  json,
  newAdminToken,
  readBody,
  sha256,
  tooMany,
} from "@/lib/api";
import { normalizeUnavailable } from "@/lib/slots";
import { isStation } from "@/lib/stations";
import { getStore } from "@/lib/store";
import { LIMITS, RELATIONS, type MoimEvent } from "@/lib/types";

type Ctx = RouteContext<"/api/events/[id]/responses">;

function validName(value: unknown): string | null {
  const name = cleanLine(value);
  if (!name || name.length > LIMITS.nameMax) return null;
  return name;
}

/**
 * 이미 있는 응답을 고치거나 지울 수 있는지 확인한다.
 * 응답한 기기(수정 토큰)이거나 모임 관리 권한이 있어야 한다.
 * 수정 토큰이 생기기 전에 저장된 응답(editHash 없음)은 관리자만 손댈 수 있다.
 */
async function mayChange(
  request: Request,
  event: MoimEvent,
  editHash: string,
  store: ReturnType<typeof getStore>,
): Promise<boolean> {
  if (await canManage(request, event, store)) return true;
  const edit = request.headers.get("x-edit-token") ?? "";
  return Boolean(edit && editHash && (await sha256(edit)) === editHash);
}

// 내 응답 저장
export async function PUT(request: Request, ctx: Ctx) {
  const { id } = await ctx.params;
  if (!EVENT_ID_PATTERN.test(id)) return fail("모임을 찾을 수 없어요.", 404);
  const body = await readBody(request);
  if (!body) return fail("요청 형식이 올바르지 않아요.");

  const name = validName(body.name);
  if (!name) return fail(`이름을 1~${LIMITS.nameMax}자로 입력해 주세요.`);
  const relation = cleanLine(body.relation);
  if (!(RELATIONS as readonly string[]).includes(relation))
    return fail("관계를 골라 주세요.");
  // 장소는 최대 3곳 (예전 화면은 station 하나만 보낸다)
  const rawStations: unknown[] = Array.isArray(body.stations)
    ? body.stations
    : body.station
      ? [body.station]
      : [];
  if (rawStations.length > LIMITS.stationsMax)
    return fail(`장소는 ${LIMITS.stationsMax}곳까지 고를 수 있어요.`);
  const stations = [...new Set(rawStations.map((s) => cleanLine(s)))].filter(
    Boolean,
  );
  if (stations.some((s) => !isStation(s)))
    return fail("목록에 있는 역을 골라 주세요.");
  const station = stations[0] ?? "";
  const foods = Array.isArray(body.foods)
    ? FOODS.filter((f) => (body.foods as unknown[]).includes(f))
    : [];
  if (!Array.isArray(body.unavailable))
    return fail("날짜 정보가 올바르지 않아요.");

  try {
    const store = getStore();
    const event = await store.getEvent(id);
    if (!event) return fail("모임을 찾을 수 없어요.", 404);

    // 이 모임에 없는 칸은 버린다
    const unavailable = normalizeUnavailable(event, body.unavailable);

    if (await tooMany(request, "respond", 120, store.hit)) {
      return fail("요청이 너무 많아요. 잠시 뒤에 다시 시도해 주세요.", 429);
    }

    const current = await store.getResponseMeta(id, name);
    const deviceToken = request.headers.get("x-device-token") ?? "";
    const deviceHash = /^[0-9a-f]{20,64}$/.test(deviceToken)
      ? await sha256(deviceToken)
      : "";
    const manage = await canManage(request, event, store);
    // 응답은 로그인한 계정으로만 한다 (모임장은 다른 사람 대신 입력할 수 있다)
    const owner = await accountOf(request, store);
    if (!owner && !manage) return fail("응답하려면 먼저 로그인해 주세요.", 401);
    const myName = owner
      ? await store.findNameByOwner(id, owner.hostHash)
      : null;
    // 모임장이 다른 사람 대신 적는 응답인지 (그 응답은 모임장 계정에 묶지 않는다)
    const proxy = manage && body.proxy === true;

    let meta = current ?? { editHash: "", deviceHash, ownerHash: "" };
    let editToken: string | undefined;

    if (current === null) {
      if (!proxy && myName) {
        return fail(
          `이미 '${myName}' 이름으로 응답했어요. 그 응답을 고쳐 주세요.`,
          409,
        );
      }
      if ((await store.countResponses(id)) >= LIMITS.participantsMax) {
        return fail(
          `한 모임에 ${LIMITS.participantsMax}명까지만 응답할 수 있어요.`,
          409,
        );
      }
      editToken = newAdminToken();
      meta = {
        editHash: await sha256(editToken),
        deviceHash: proxy ? "" : deviceHash,
        ownerHash: proxy || !owner ? "" : owner.hostHash,
      };
    } else {
      const ownedByMe = Boolean(
        owner && current.ownerHash && current.ownerHash === owner.hostHash,
      );
      // 계정이 생기기 전의 응답은 처음 응답한 브라우저(수정 토큰)로 고칠 수 있다
      const legacyToken =
        !current.ownerHash &&
        (await mayChange(request, event, current.editHash, store));
      if (!manage && !ownedByMe && !legacyToken) {
        return fail(
          "이 이름의 응답은 응답한 사람만 고칠 수 있어요. 다른 사람이라면 이름을 조금 다르게 적어 주세요.",
          409,
        );
      }
      // 예전 응답을 본인이 로그인해서 고치면 그 계정에 묶는다
      if (legacyToken && owner && !myName && !proxy)
        meta = { ...current, ownerHash: owner.hostHash };
    }

    const response = {
      name,
      relation,
      station,
      stations,
      foods,
      unavailable,
      updatedAt: Date.now(),
      hidden: body.hidden === true,
    };
    await store.putResponse(id, response, meta);
    return json({ response, editToken });
  } catch (error) {
    return handleError(error);
  }
}

// 응답 지우기 (응답한 기기 또는 주최자)
export async function DELETE(request: Request, ctx: Ctx) {
  const { id } = await ctx.params;
  if (!EVENT_ID_PATTERN.test(id)) return fail("모임을 찾을 수 없어요.", 404);
  const body = await readBody(request);
  const name = validName(body?.name);
  if (!name) return fail("이름이 올바르지 않아요.");
  try {
    const store = getStore();
    const event = await store.getEvent(id);
    if (!event) return fail("모임을 찾을 수 없어요.", 404);
    const current = await store.getResponseMeta(id, name);
    if (current === null) return json({ ok: true });
    const owner = await accountOf(request, store);
    const ownedByMe = Boolean(
      owner && current.ownerHash && current.ownerHash === owner.hostHash,
    );
    if (
      !ownedByMe &&
      !(await canManage(request, event, store)) &&
      !(
        !current.ownerHash &&
        (await mayChange(request, event, current.editHash, store))
      )
    ) {
      return fail("이 응답은 응답한 사람이나 모임장만 지울 수 있어요.", 403);
    }
    await store.deleteResponse(id, name);
    return json({ ok: true });
  } catch (error) {
    return handleError(error);
  }
}
