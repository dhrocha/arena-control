import { describe, expect, it } from "vitest";
import {
  buildPriorityPlaylist,
  countEnabledByTier,
  expandSponsorCarouselItems,
  normalizeSponsorTier,
  pickPrioritySponsor,
  SPONSOR_TIER_ORDER,
  tierVacancyError,
} from "./playlist.ts";
import type { Sponsor } from "../types/index.ts";

function sponsor(partial: Partial<Sponsor> & Pick<Sponsor, "id" | "tier">): Sponsor {
  return {
    name: partial.id,
    mediaUrl: "/x.png",
    mediaType: "image",
    videoUrl: null,
    extraImageUrls: [],
    slots: ["halftime", "idle"],
    enabled: true,
    createdAt: 1,
    updatedAt: 1,
    ...partial,
  };
}

describe("normalizeSponsorTier", () => {
  it("mapeia standard legado para amigo", () => {
    expect(normalizeSponsorTier("standard")).toBe("amigo");
  });
});

describe("buildPriorityPlaylist", () => {
  it("ordena Master → Oficial → Parceiro → Amigo", () => {
    const playlist = buildPriorityPlaylist([
      sponsor({ id: "a1", tier: "amigo" }),
      sponsor({ id: "m1", tier: "master" }),
      sponsor({ id: "p1", tier: "parceiro" }),
      sponsor({ id: "o1", tier: "oficial" }),
    ]);
    const ids = playlist.map((item) => item.sponsorId);
    expect(ids.indexOf("m1")).toBeLessThan(ids.indexOf("o1"));
    expect(ids.indexOf("o1")).toBeLessThan(ids.indexOf("p1"));
    expect(ids.indexOf("p1")).toBeLessThan(ids.indexOf("a1"));
  });

  it("expande imagens extras do Master como beats do mesmo tier", () => {
    const playlist = buildPriorityPlaylist([
      sponsor({
        id: "m1",
        tier: "master",
        extraImageUrls: ["/m-extra-1.png", "/m-extra-2.png"],
      }),
      sponsor({ id: "a1", tier: "amigo" }),
    ]);
    expect(playlist).toEqual([
      { sponsorId: "m1", imageUrl: null },
      { sponsorId: "m1", imageUrl: "/m-extra-1.png" },
      { sponsorId: "m1", imageUrl: "/m-extra-2.png" },
      { sponsorId: "a1", imageUrl: null },
    ]);
  });
});

describe("expandSponsorCarouselItems", () => {
  it("não duplica a imagem principal nas extras", () => {
    const items = expandSponsorCarouselItems(
      sponsor({
        id: "m1",
        tier: "master",
        mediaUrl: "/x.png",
        extraImageUrls: ["/x.png", "/y.png"],
      })
    );
    expect(items).toEqual([
      { sponsorId: "m1", imageUrl: null },
      { sponsorId: "m1", imageUrl: "/y.png" },
    ]);
  });
});

describe("pickPrioritySponsor", () => {
  it("prefere o tier mais alto disponível", () => {
    const picked = pickPrioritySponsor([
      sponsor({ id: "a1", tier: "amigo" }),
      sponsor({ id: "o1", tier: "oficial" }),
    ]);
    expect(picked?.id).toBe("o1");
  });
});

describe("tierVacancyError", () => {
  it("bloqueia segundo Master ativo", () => {
    const list = [sponsor({ id: "m1", tier: "master" })];
    expect(tierVacancyError(list, "master")).toMatch(/Master/);
    expect(tierVacancyError(list, "master", "m1")).toBeNull();
  });

  it("amigo não tem limite", () => {
    const list = SPONSOR_TIER_ORDER.flatMap((tier, i) =>
      tier === "amigo" ? [sponsor({ id: `a${i}`, tier: "amigo" })] : []
    );
    expect(countEnabledByTier(list, "amigo")).toBe(1);
    expect(tierVacancyError(list, "amigo")).toBeNull();
  });
});
