import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  GeminiCheckSchema,
  acceptLandscape,
  annotateFoundReview,
  applyReviewDecision,
  applyShortlistGates,
  attachVerifiedLocalHits,
  cardFromFound,
  cardFromStoredFound,
  derivePublicCard,
  dropWithoutProof,
  foundFacts,
  freshCategoryCheck,
  mergePlaceRoster,
  rejectPlaceLanding,
  serviceKeywords,
  tradePlaceName,
  chooseSiteEmail,
  chooseListedPhone,
  citedLocalHits,
  companiesWithLocalMention,
  directoryHostsIn,
  emailsInPage,
  lookupFoundOutcome,
  mergeGeminiCandidates,
  reviewFoundFirms,
  reviewedGeminiCompanies,
  sameHostContactUrl,
  rankFound,
  selectFoundFirms,
  selectFreshFound,
  type GeminiCandidate,
  type GeminiEvidenceResult,
  type GeminiReview,
} from "@h3-trust/schema";
import {
  candidateBatches,
  readGeminiPayload,
  releaseHeldSearch,
  runGeminiFoundSlice,
} from "./hhh-gemini-run.js";
import { confirmPointers } from "./hhh-verify.js";
import { findCompletionBody, findMessages } from "./hhh-gemini-search.js";
import { fillCandidateContacts, screenCandidateSites } from "./site-contact.js";
import { readPlaceRoster } from "./place-roster.js";
import {
  filterCheckToCitations,
  filterEvidenceToCitations,
  filterLandscapeToCitations,
  proposedCandidates,
  proposedOrganizations,
} from "./hhh-gemini-search.js";

const alkmaarCheck = GeminiCheckSchema.parse({
  place: "Alkmaar",
  trade: "installatie",
  checked_on: "2026-10-18",
  sources: [
    {
      id: "s1",
      name: "Bedrijvenvereniging Beverkoog",
      url: "https://beverkoog.nl/bedrijfsregister",
      category: "local_business_association",
      scope: "local",
      place: "Alkmaar",
      description: "Openbaar bedrijvenregister van industrieterrein Beverkoog",
      list_public: true,
    },
    {
      id: "s1b",
      name: "Bedrijvenvereniging Beverkoog",
      url: "https://beverkoog.nl/leden",
      category: "local_business_association",
      scope: "local",
      place: "Alkmaar",
      description: "Tweede pagina van hetzelfde register",
      list_public: true,
    },
    {
      id: "s2",
      name: "AFC '34 Alkmaar",
      url: "https://afc34.nl/sponsoring/",
      category: "sports_club",
      scope: "local",
      place: "Alkmaar",
      description: "Sponsorpagina van voetbalvereniging AFC '34",
      list_public: true,
    },
    {
      id: "s3",
      name: "8 October Vereeniging",
      url: "https://8october.nl/sponsoren/",
      category: "festivity",
      scope: "local",
      place: "Alkmaar",
      description: "Sponsorpagina van de 8 October Vereeniging",
      list_public: true,
    },
    {
      id: "s4",
      name: "v.v. Alkmaarsche Boys",
      url: "https://alkmaarscheboys.nl/sponsoren",
      category: "sports_club",
      scope: "local",
      place: "Alkmaar",
      description: "Sponsoroverzicht van v.v. Alkmaarsche Boys",
      list_public: true,
    },
    {
      id: "s5",
      name: "NVKL",
      url: "https://nvkl.nl/leden",
      category: "branch_association",
      scope: "national",
      description: "Landelijk koude- en klimaatcertificaat",
      list_public: true,
    },
    {
      id: "s6",
      name: "Coppens Alkmaar",
      url: "https://coppensalkmaar.nl/over-ons",
      category: "local_business_association",
      scope: "local",
      description: "Eigen website",
      list_public: true,
    },
  ],
  companies: [
    {
      name: "Coppens Alkmaar",
      place: "Alkmaar",
      phone: "072 - 511 42 30",
      email: "info@coppensalkmaar.nl",
      website: "https://coppensalkmaar.nl",
      claims: [
        {
          kind: "ov",
          outcome: "member",
          about: "company",
          org_name: "Bedrijvenvereniging Beverkoog",
          relation: "Vermeld in het bedrijvenregister van industrieterrein Beverkoog",
          source_ids: ["s1", "s1b"],
          pages_checked: ["https://beverkoog.nl/bedrijfsregister"],
          note: "Vermeld als Coppens Alkmaar BV",
        },
        {
          kind: "sports_club",
          outcome: "sponsor",
          about: "company",
          org_name: "AFC '34",
          relation: "Kledingsponsor van AFC '34",
          source_ids: ["s2"],
          pages_checked: ["https://afc34.nl/sponsoring/"],
          note: null,
        },
        {
          kind: "ov",
          outcome: "member",
          about: "company",
          org_name: "Coppens Alkmaar",
          relation: "Staat op de eigen site",
          source_ids: ["s6"],
          pages_checked: [],
          note: null,
        },
      ],
    },
    {
      name: "Installatiebedrijf Kusch",
      place: "Alkmaar",
      phone: "072 - 562 34 34",
      email: "info@kuschalkmaar.nl",
      website: "https://www.kuschalkmaar.nl",
      claims: [
        {
          kind: "ov",
          outcome: "member",
          about: "company",
          org_name: "Bedrijvenvereniging Beverkoog",
          relation: "Vermeld in het bedrijvenregister van industrieterrein Beverkoog",
          source_ids: ["s1"],
          pages_checked: ["https://beverkoog.nl/bedrijfsregister"],
          note: null,
        },
        {
          kind: "festivity",
          outcome: "sponsor",
          about: "company",
          org_name: "8 October Vereeniging",
          relation: "Sponsor van Alkmaar Ontzet",
          source_ids: ["s3"],
          pages_checked: ["https://8october.nl/sponsoren/"],
          note: null,
        },
        {
          kind: "sports_club",
          outcome: "sponsor",
          about: "company",
          org_name: "v.v. Alkmaarsche Boys",
          relation: "Bordsponsor van Alkmaarsche Boys",
          source_ids: ["s4"],
          pages_checked: ["https://alkmaarscheboys.nl/sponsoren"],
          note: null,
        },
      ],
    },
    {
      name: "Alleen Certificaat",
      website: "https://cert.example",
      claims: [
        {
          kind: "ov",
          outcome: "member",
          about: "company",
          org_name: "NVKL",
          relation: "Lid van NVKL",
          source_ids: ["s5"],
          pages_checked: [],
          note: null,
        },
      ],
    },
    {
      name: "Joost Beers Installatietechniek",
      website: "https://www.joostbeers.nl",
      claims: [
        {
          kind: "ov",
          outcome: "mentioned",
          about: "person",
          org_name: "Ondernemersvereniging Oudorp",
          relation: "Een andere Joost Beers stond op een kandidatenlijst",
          source_ids: ["s1"],
          pages_checked: [],
          note: null,
        },
      ],
    },
  ],
});

const candidates: GeminiCandidate[] = [
  {
    name: "Coppens Alkmaar",
    website: "https://coppensalkmaar.nl",
    address: "Berenkoog 110, Alkmaar",
    phone: "072 - 511 42 30",
    email: "info@coppensalkmaar.nl",
  },
  {
    name: "Installatiebedrijf Kusch",
    website: "https://www.kuschalkmaar.nl",
    address: "Hazenkoog 12, Alkmaar",
    phone: "072 - 562 34 34",
    email: "info@kuschalkmaar.nl",
  },
  {
    name: "Loodgietersbedrijf Rob Houtkooper",
    website: "https://robhoutkooper.nl",
    address: "Alkmaar",
    phone: "06 - 13 93 88 99",
    email: "",
  },
  {
    name: "Alleen Certificaat",
    website: "https://cert.example",
    address: "",
    phone: "",
    email: "",
  },
  {
    name: "Joost Beers Installatietechniek",
    website: "https://www.joostbeers.nl",
    address: "Oudorp",
    phone: "",
    email: "",
  },
];

describe("gemini local mention gate", () => {
  it("keeps firms with a local mention and scores unique sources up to 4", () => {
    const found = companiesWithLocalMention(candidates, alkmaarCheck);
    assert.deepEqual(
      found.map((row) => row.name),
      ["Installatiebedrijf Kusch", "Coppens Alkmaar"],
    );
    const kusch = found[0]!;
    const coppens = found[1]!;
    assert.equal(kusch.sourceCount, 3);
    assert.equal(kusch.hits.length, 3);
    assert.equal(coppens.sourceCount, 2);
    assert.equal(coppens.hits.length, 2);
    assert.equal(
      coppens.hits.some((hit) => hit.host === "coppensalkmaar.nl"),
      false,
    );
    assert.match(kusch.matchNote, /Beverkoog/);
    assert.match(kusch.matchNote, /Ontzet/);
  });

  it("caps the quality band at 4 and still lists the fifth source", () => {
    const check = GeminiCheckSchema.parse({
      sources: [1, 2, 3, 4, 5].map((n) => ({
        id: `p${n}`,
        name: `Club ${n}`,
        url: `https://club${n}.nl/sponsors`,
        category: "sponsorship",
        scope: "local",
      })),
      companies: [
        {
          name: "Vijf Bronnen",
          website: "https://vijf.example",
          claims: [1, 2, 3, 4, 5].map((n) => ({
            kind: "sport",
            outcome: "sponsor",
            about: "company",
            org_name: `Club ${n}`,
            relation: `Sponsor van club ${n}`,
            source_ids: [`p${n}`],
          })),
        },
      ],
    });
    const found = companiesWithLocalMention(
      [
        {
          name: "Vijf Bronnen",
          website: "https://vijf.example",
          address: "",
          phone: "",
          email: "",
        },
      ],
      check,
    );
    assert.equal(found.length, 1);
    assert.equal(found[0]!.sourceCount, 4);
    assert.equal(found[0]!.hits.length, 5);
  });

  it("returns only locally mentioned firms and caps the result at three", () => {
    const firms: GeminiCandidate[] = [1, 2, 3, 4].map((n) => ({
      name: `Lokale Firma ${n}`,
      website: `https://firma${n}.example`,
      address: "Lisse",
      phone: `06 1234000${n}`,
      email: "",
    }));
    const check = GeminiCheckSchema.parse({
      sources: [1, 2, 3, 4].map((n) => ({
        id: `s${n}`,
        name: `Club ${n}`,
        url: `https://club${n}.example/sponsors`,
        category: "sports_club",
        scope: "local",
      })),
      companies: [1, 2, 3, 4].map((n) => ({
        name: `Lokale Firma ${n}`,
        claims: [
          {
            kind: "sport",
            outcome: "sponsor",
            about: "company",
            org_name: `Club ${n}`,
            relation: `Sponsor van Club ${n}`,
            observed_name: `Lokale Firma ${n}`,
            source_ids: [`s${n}`],
          },
        ],
      })),
    });
    assert.deepEqual(
      companiesWithLocalMention(firms, check).map((row) => row.name),
      ["Lokale Firma 1", "Lokale Firma 2", "Lokale Firma 3"],
    );
    for (const count of [1, 2, 3]) {
      const partial = GeminiCheckSchema.parse({
        ...check,
        sources: check.sources.slice(0, count),
        companies: check.companies.slice(0, count),
      });
      assert.equal(companiesWithLocalMention(firms, partial).length, count);
    }
    assert.deepEqual(companiesWithLocalMention(firms, GeminiCheckSchema.parse({})), []);
  });
});

describe("first search firms", () => {
  it("keeps a named firm when its site was not in the citations and drops a lead site", () => {
    const kept = selectFoundFirms([
      {
        name: "Dakdekkersbedrijf Zundert",
        website: "https://dakdekker-zundert.nl",
        address: "Molenstraat 1, Zundert",
        phone: "076 123 4567",
        email: "",
      },
      {
        name: "Werkspot",
        website: "https://www.werkspot.nl/dakdekker",
        address: "",
        phone: "085 123 4567",
        email: "",
      },
    ]);
    assert.deepEqual(
      kept.map((row) => row.name),
      ["Dakdekkersbedrijf Zundert"],
    );
  });

  it("keeps a named firm that has a phone and no website", () => {
    const read = proposedCandidates({
      companies: [
        {
          name: "Loodgietersbedrijf De Bollen",
          website: "",
          address: "Heereweg 12, Lisse",
          phone: "0252 412 345",
          email: "",
        },
      ],
    });
    const kept = reviewFoundFirms(read).kept;
    assert.equal(kept.length, 1);
    assert.equal(kept[0]?.name, "Loodgietersbedrijf De Bollen");
    assert.equal(kept[0]?.website, "");
    assert.equal(kept[0]?.phone, "0252 412 345");
  });

  it("sends a firm with a local mention as locally known and keeps phone and email", () => {
    const [known] = companiesWithLocalMention([candidates[0]!], alkmaarCheck);
    const card = cardFromFound({
      id: "11111111-1111-4111-8111-111111111111",
      row: known!,
      place: "Alkmaar",
      tradeId: "hvac",
      observedAt: "2026-10-26T00:00:00.000Z",
    });
    assert.ok(card);
    assert.equal(card.status, "lokaal_verbonden");
    assert.equal(card.phone, "072 - 511 42 30");
    assert.equal(card.email, "info@coppensalkmaar.nl");
    assert.ok(card.evidence.some((item) => item.kind === "ov"));
  });

  it("reads a Dutch naam and telefoon", () => {
    const read = proposedCandidates({
      companies: [
        {
          naam: "Loodgietersbedrijf De Bollen",
          telefoon: "0252 412 345",
          adres: "Heereweg 12, Lisse",
        },
      ],
    });
    const kept = reviewFoundFirms(read).kept;
    assert.equal(kept.length, 1);
    assert.equal(kept[0]?.name, "Loodgietersbedrijf De Bollen");
    assert.equal(kept[0]?.phone, "0252 412 345");
    assert.equal(kept[0]?.address, "Heereweg 12, Lisse");
  });

  it("drops an 085 number and still keeps ten other candidates", () => {
    const read = proposedCandidates({
      companies: Array.from({ length: 11 }, (_, index) => ({
        name: `Firma ${index + 1}`,
        website: `https://firma-${index + 1}.example`,
        address: `Straat ${index + 1}, Lisse`,
        phone:
          index === 0 ? "085 123 4567" : `06 123400${String(index).padStart(2, "0")}`,
        candidate_basis: ["Eigen website en vestigingsadres"],
        risk_flags: index === 0 ? ["Alleen een 085-nummer gevonden"] : [],
      })),
    });
    const reviewed = reviewFoundFirms(read);
    assert.equal(reviewed.kept.length, 10);
    assert.equal(reviewed.kept[0]?.name, "Firma 2");
    assert.equal(reviewed.kept[0]?.phone.startsWith("06"), true);
    assert.ok(reviewed.skipped.some((line) => line.includes("Firma 1: service number")));
  });
});

describe("model words for a football sponsor", () => {
  it("keeps kind sponsor and category football_club as one sport source", () => {
    const check = GeminiCheckSchema.parse({
      sources: [
        {
          id: "s1",
          name: "Bedrijvenvereniging Beverkoog",
          url: "https://www.beverkoog.nl/bedrijf-beverkoog/coppens-alkmaar-bv",
          category: "local_business_association",
          scope: "local",
          place: "Alkmaar",
        },
        {
          id: "s2",
          name: "Alkmaarsche Boys",
          url: "https://www.alkmaarscheboys.nl/248/3963/nieuws-van-de-sponsorcommissie/",
          category: "football_club",
          scope: "local",
          place: "Alkmaar",
        },
      ],
      companies: [
        {
          name: "Coppens Alkmaar",
          phone: "072 - 511 42 30",
          email: "info@coppensalkmaar.nl",
          website: "https://coppensalkmaar.nl",
          claims: [
            {
              kind: "ov",
              outcome: "member",
              about: "company",
              org_name: "Bedrijvenvereniging Beverkoog",
              relation: "Vermeld in het bedrijfsregister van het industrieterrein",
              source_ids: ["s1"],
            },
          ],
        },
        {
          name: "Installatiebedrijf Kusch",
          phone: "072 - 562 34 34",
          email: "info@kuschalkmaar.nl",
          website: "https://www.kuschalkmaar.nl",
          claims: [
            {
              kind: "sponsor",
              outcome: "sponsor",
              about: "company",
              org_name: "Alkmaarsche Boys",
              relation: "Sponsor van voetbalclub Alkmaarsche Boys",
              source_ids: ["s2"],
            },
          ],
        },
      ],
    });
    const found = companiesWithLocalMention(
      [
        {
          name: "Coppens Alkmaar",
          website: "https://coppensalkmaar.nl",
          address: "",
          phone: "",
          email: "",
        },
        {
          name: "Installatiebedrijf Kusch",
          website: "https://www.kuschalkmaar.nl",
          address: "",
          phone: "",
          email: "",
        },
      ],
      check,
    );
    assert.deepEqual(
      found.map((row) => [row.name, row.sourceCount, row.hits[0]?.kind]),
      [
        ["Coppens Alkmaar", 1, "ov"],
        ["Installatiebedrijf Kusch", 1, "sport"],
      ],
    );
  });
});

describe("fast local check batches", () => {
  it("splits ten candidates into two batches of five", () => {
    const rows: GeminiCandidate[] = Array.from({ length: 10 }, (_, index) => ({
      name: `Firma ${index + 1}`,
      website: `https://firma-${index + 1}.example`,
      address: "Lisse",
      phone: "",
      email: "",
    }));
    const [first, second] = candidateBatches(rows);
    assert.deepEqual(
      first.map((row) => row.name),
      ["Firma 1", "Firma 2", "Firma 3", "Firma 4", "Firma 5"],
    );
    assert.deepEqual(
      second.map((row) => row.name),
      ["Firma 6", "Firma 7", "Firma 8", "Firma 9", "Firma 10"],
    );
  });

  it("keeps only cited sources with the observed company name", () => {
    const check = GeminiCheckSchema.parse({
      sources: [
        {
          id: "club",
          name: "FC Lisse",
          url: "https://fclisse.nl/sponsors",
          category: "football_club",
          scope: "local",
        },
        {
          id: "invented",
          name: "Verzonnen Club",
          url: "https://verzonnen.example/sponsors",
          category: "sports_club",
          scope: "local",
        },
      ],
      companies: [
        {
          name: "Van der Zaal",
          claims: [
            {
              kind: "sport",
              outcome: "sponsor",
              about: "company",
              org_name: "FC Lisse",
              relation: "Balsponsor van FC Lisse",
              observed_name: "Schildersbedrijf Van der Zaal",
              source_ids: ["club", "invented"],
            },
            {
              kind: "sport",
              outcome: "sponsor",
              about: "company",
              org_name: "FC Lisse",
              relation: "Sponsor",
              observed_name: "Een ander bedrijf",
              source_ids: ["club"],
            },
          ],
        },
      ],
    });
    const filtered = filterCheckToCitations(check, ["https://fclisse.nl/sponsors"]);
    assert.deepEqual(
      filtered.sources.map((source) => source.id),
      ["club"],
    );
    assert.equal(filtered.companies.length, 1);
    assert.equal(filtered.companies[0]?.claims.length, 1);
    assert.deepEqual(filtered.companies[0]?.claims[0]?.source_ids, ["club"]);
  });
});

describe("a phone book is not local presence", () => {
  const painters: GeminiCandidate[] = [
    {
      name: "Schildersbedrijf Van der Zaal",
      website: "https://schildersbedrijfvanderzaal.nl",
      address: "Meer en Duin 8a, Lisse",
      phone: "0252 414150",
      email: "",
    },
    {
      name: "Marseille Schilders BV",
      website: "https://marseille-schilders.nl",
      address: "Vennestraat 52k, Lisse",
      phone: "0252 422629",
      email: "",
    },
    {
      name: "Daudeij Schilderwerken",
      website: "https://daudeijschilderwerken.nl",
      address: "Meer en Duin 80, Lisse",
      phone: "0252 506924",
      email: "",
    },
    {
      name: "Schildersbedrijf Van Beek",
      website: "https://schildersbedrijfvanbeek.nl",
      address: "Nassaupark 67, Lisse",
      phone: "06 53264413",
      email: "",
    },
    {
      name: "TKN-Schildersbedrijf",
      website: "https://tkn-schildersbedrijf.nl",
      address: "Rosa Spierstraat 7, Lisse",
      phone: "06 14629884",
      email: "",
    },
  ];

  const lisseCheck = GeminiCheckSchema.parse({
    place: "Lisse",
    trade: "schilder",
    sources: [
      {
        id: "reg",
        name: "Bedrijvenregister.nl – Schilderen en glaszetten in Lisse",
        url: "https://www.bedrijvenregister.nl/schilderen-en-glaszetten/lisse",
        category: "local_business_association",
        scope: "local",
      },
      {
        id: "tel",
        name: "Telefoonboek.nl – Schilders Lisse",
        url: "https://www.telefoonboek.nl/zoeken/schilders/lisse/",
        category: "local_business_association",
        scope: "local",
      },
      {
        id: "fc",
        name: "FC Lisse",
        url: "https://fclisse.nl/sponsors",
        category: "football_club",
        scope: "local",
        place: "Lisse",
      },
      {
        id: "portaal",
        name: "FC Lisse SponsorPortaal",
        url: "https://fclisse.nl/sponsorportaal",
        category: "sponsorship",
        scope: "local",
        place: "Lisse",
      },
      {
        id: "krant",
        name: "Lisse Krant",
        url: "https://www.lissekrant.nl/bedrijvengids",
        category: "local_press",
        scope: "local",
        place: "Lisse",
      },
    ],
    companies: [
      {
        name: "Schildersbedrijf Van der Zaal",
        website: "https://schildersbedrijfvanderzaal.nl",
        claims: [
          {
            kind: "ov",
            outcome: "mentioned",
            about: "company",
            org_name: "Bedrijvenregister",
            relation: "Vermeld in het bedrijvenregister met SBI-code 4334 in Lisse.",
            source_ids: ["reg", "tel"],
          },
          {
            kind: "sport",
            outcome: "sponsor",
            about: "company",
            org_name: "FC Lisse",
            relation: "Balsponsor van FC Lisse bij thuiswedstrijden",
            source_ids: ["fc"],
          },
        ],
      },
      {
        name: "Marseille Schilders BV",
        website: "https://marseille-schilders.nl",
        claims: [
          {
            kind: "sponsor",
            outcome: "sponsor",
            about: "company",
            org_name: "FC Lisse",
            relation: "Opgenomen in het SponsorPortaal van FC Lisse",
            source_ids: ["portaal", "tel"],
          },
        ],
      },
      {
        name: "Daudeij Schilderwerken",
        website: "https://daudeijschilderwerken.nl",
        claims: [
          {
            kind: "ov",
            outcome: "mentioned",
            about: "company",
            relation: "Vermeld in de telefoongids voor schilders in Lisse.",
            source_ids: ["tel", "reg"],
          },
        ],
      },
      {
        name: "Schildersbedrijf Van Beek",
        website: "https://schildersbedrijfvanbeek.nl",
        claims: [
          {
            kind: "press",
            outcome: "mentioned",
            about: "company",
            org_name: "Lisse Krant",
            relation: "Vermeld in de bedrijvengids van de Lisse Krant",
            source_ids: ["krant"],
          },
        ],
      },
      {
        name: "TKN-Schildersbedrijf",
        website: "https://tkn-schildersbedrijf.nl",
        claims: [
          {
            kind: "ov",
            outcome: "mentioned",
            about: "company",
            org_name: "Lijst",
            relation: "Vermeld in het bedrijvenregister met SBI-code 4334 in Lisse.",
            source_ids: ["reg"],
          },
        ],
      },
    ],
  });

  it("keeps club proof and drops directories and local press", () => {
    assert.deepEqual(directoryHostsIn(lisseCheck), [
      "bedrijvenregister.nl",
      "telefoonboek.nl",
    ]);
    const found = companiesWithLocalMention(painters, lisseCheck);
    const zaal = found.find((row) => row.name === "Schildersbedrijf Van der Zaal");
    const marseille = found.find((row) => row.name === "Marseille Schilders BV");
    assert.equal(zaal?.matchNote, "Balsponsor van FC Lisse bij thuiswedstrijden");
    assert.equal(zaal?.hits[0]?.kind, "sport");
    assert.equal(
      zaal?.hits.some(
        (hit) => hit.host === "telefoonboek.nl" || hit.host === "bedrijvenregister.nl",
      ),
      false,
    );
    assert.equal(marseille?.matchNote, "Opgenomen in het SponsorPortaal van FC Lisse");
    assert.equal(marseille?.sourceCount, 1);
    assert.deepEqual(
      found.map((row) => row.name).sort(),
      ["Marseille Schilders BV", "Schildersbedrijf Van der Zaal"].sort(),
    );
    const card = cardFromFound({
      id: "11111111-1111-4111-8111-111111111111",
      row: zaal!,
      place: "Lisse",
      tradeId: "paint",
      observedAt: "2026-10-27T07:29:23.815Z",
    });
    assert.ok(card);
    assert.equal(card.status, "lokaal_verbonden");
    assert.deepEqual(card.badges, [
      "website_bevestigd",
      "adres_aanwezig",
      "lokaal_verbonden",
    ]);
    assert.equal(card.tradeLabel, "Schilders");
  });

  it("drops an SBI sentence even when the host is not a known directory", () => {
    const check = GeminiCheckSchema.parse({
      sources: [
        {
          id: "s1",
          name: "Lijst",
          url: "https://ergens-lokaal.nl/schilders",
          category: "local_business_association",
          scope: "local",
        },
      ],
      companies: [
        {
          name: "Daudeij Schilderwerken",
          website: "https://daudeijschilderwerken.nl",
          claims: [
            {
              kind: "ov",
              outcome: "mentioned",
              about: "company",
              org_name: "Bedrijvenregister",
              relation: "Vermeld in het bedrijvenregister met SBI-code 4334 in Lisse.",
              source_ids: ["s1"],
            },
          ],
        },
      ],
    });
    const found = companiesWithLocalMention(
      [
        {
          name: "Daudeij Schilderwerken",
          website: "https://daudeijschilderwerken.nl",
          address: "",
          phone: "",
          email: "",
        },
      ],
      check,
    );
    assert.equal(found.length, 0);
  });
});

describe("stored gevonden lookup", () => {
  const fresh = "2027-01-01T00:00:00.000Z";
  const now = Date.parse("2026-10-18T12:00:00.000Z");

  it("returns gevonden firms and skips a knocked-out firm and a recommendation", () => {
    const companies = selectFreshFound(
      [
        {
          id: "11111111-1111-4111-8111-111111111111",
          name: "Kusch",
          website_url: "https://kusch.example",
          localAuthenticity: { verdict: "thin_local" },
          partnerTrust: {
            status: "gevonden",
            tradeId: "bath",
            postcode4: "1811",
            score: 3,
            elementCodes: [],
            facts: [
              {
                kind: "ov",
                sourceUrl: "https://beverkoog.nl/bedrijfsregister",
                sourceName: "Beverkoog",
                observedAt: "2026-10-18T00:00:00.000Z",
                expiresAt: fresh,
              },
            ],
          },
        },
        {
          id: "22222222-2222-4222-8222-222222222222",
          name: "Nep Lokaal",
          website_url: "https://nep.example",
          localAuthenticity: { verdict: "fake_local" },
          partnerTrust: {
            status: "gevonden",
            tradeId: "bath",
            postcode4: "1811",
            score: 2,
            elementCodes: [],
            facts: [
              {
                kind: "sport",
                sourceUrl: "https://club.example/sponsors",
                observedAt: "2026-10-18T00:00:00.000Z",
                expiresAt: fresh,
              },
            ],
          },
        },
        {
          id: "33333333-3333-4333-8333-333333333333",
          name: "Aanbevolen",
          website_url: "https://tip.example",
          partnerTrust: {
            status: "aanbevolen_door_klant",
            tradeId: "bath",
            postcode4: "1811",
            score: 4,
            elementCodes: [],
            facts: [
              {
                kind: "ov",
                sourceUrl: "https://ov.example",
                observedAt: "2026-10-18T00:00:00.000Z",
                expiresAt: fresh,
              },
            ],
          },
        },
      ],
      { tradeId: "bath", postcode4: "1811" },
      now,
    );
    assert.deepEqual(
      companies.map((company) => company.name),
      ["Kusch"],
    );
  });

  it("does not treat a stored phone book or SBI line as local proof", () => {
    const phoneBook = {
      id: "44444444-4444-4444-8444-444444444444",
      name: "Daudeij Schilderwerken",
      website_url: "https://daudeijschilderwerken.nl",
      partnerTrust: {
        status: "gevonden" as const,
        tradeId: "paint",
        postcode4: "2161",
        score: 2,
        elementCodes: [],
        matchNote: "Vermeld in het bedrijvenregister met SBI-code 4334 in Lisse.",
        facts: [
          {
            kind: "ov" as const,
            sourceUrl: "https://www.telefoonboek.nl/zoeken/schilders/lisse/",
            sourceName: "Telefoonboek.nl – Schilders Lisse",
            observedAt: "2026-10-27T07:29:23.815Z",
            expiresAt: fresh,
          },
          {
            kind: "ov" as const,
            sourceUrl: "https://www.bedrijvenregister.nl/schilderen-en-glaszetten/lisse",
            sourceName: "Bedrijvenregister.nl",
            observedAt: "2026-10-27T07:29:23.815Z",
            expiresAt: fresh,
          },
        ],
      },
    };
    const club = {
      id: "55555555-5555-4555-8555-555555555555",
      name: "Schildersbedrijf Van der Zaal",
      website_url: "https://schildersbedrijfvanderzaal.nl",
      partnerTrust: {
        status: "gevonden" as const,
        tradeId: "paint",
        postcode4: "2161",
        score: 2,
        elementCodes: [],
        matchNote:
          "Vermeld in het bedrijvenregister met SBI-code 4334 in Lisse. · Balsponsor van FC Lisse",
        facts: [
          {
            kind: "ov" as const,
            sourceUrl: "https://www.telefoonboek.nl/zoeken/schilders/lisse/",
            sourceName: "Telefoonboek.nl",
            observedAt: "2026-10-27T07:29:23.815Z",
            expiresAt: fresh,
          },
          {
            kind: "sport" as const,
            sourceUrl: "https://fclisse.nl/sponsors",
            sourceName: "FC Lisse",
            observedAt: "2026-10-27T07:29:23.815Z",
            expiresAt: fresh,
          },
        ],
      },
    };
    const freshFirms = selectFreshFound(
      [phoneBook, club],
      { tradeId: "paint", postcode4: "2161" },
      now,
    );
    assert.deepEqual(
      freshFirms.map((company) => company.name),
      ["Schildersbedrijf Van der Zaal"],
    );
    assert.equal(cardFromStoredFound(phoneBook, "Lisse"), null);
    const card = cardFromStoredFound(club, "Lisse");
    assert.equal(card?.matchNote, "FC Lisse");
    assert.deepEqual(
      card?.evidence.map((item) => item.url),
      ["https://fclisse.nl/sponsors"],
    );
  });

  it("keeps a fresh website fact and drops an expired fact or a model claim", () => {
    const websiteOnly = {
      id: "66666666-6666-4666-8666-666666666666",
      name: "Alleen Site",
      website_url: "https://alleen.example",
      partnerTrust: {
        status: "gevonden" as const,
        tradeId: "electro",
        postcode4: "2161",
        score: 1,
        elementCodes: [],
        facts: [
          {
            kind: "website" as const,
            sourceUrl: "https://alleen.example",
            observedAt: "2026-10-18T00:00:00.000Z",
            expiresAt: fresh,
            verification: "page_fetched" as const,
          },
        ],
      },
    };
    const expired = {
      ...websiteOnly,
      id: "77777777-7777-4777-8777-777777777777",
      name: "Verlopen",
      partnerTrust: {
        ...websiteOnly.partnerTrust,
        facts: [
          {
            ...websiteOnly.partnerTrust.facts[0]!,
            expiresAt: "2026-01-01T00:00:00.000Z",
          },
        ],
      },
    };
    const claimed = {
      ...websiteOnly,
      id: "88888888-8888-4888-8888-888888888888",
      name: "Alleen Bewering",
      partnerTrust: {
        ...websiteOnly.partnerTrust,
        facts: [
          {
            ...websiteOnly.partnerTrust.facts[0]!,
            verification: "model_claim" as const,
          },
        ],
      },
    };
    const kept = selectFreshFound(
      [websiteOnly, expired, claimed],
      { tradeId: "electro", postcode4: "2161" },
      now,
    );
    assert.deepEqual(
      kept.map((company) => company.name),
      ["Alleen Site"],
    );
    const card = cardFromStoredFound(websiteOnly, "Lisse", now);
    assert.equal(card?.status, "gevonden");
    assert.ok(card?.badges.includes("website_bevestigd"));
    assert.ok(card?.badges.includes("beperkt_bewijs"));
    assert.equal(card?.badges.includes("lokaal_verbonden"), false);
    assert.equal(card?.badges.includes("domein_geverifieerd"), false);
  });
});

describe("public card from facts", () => {
  const observedAt = "2026-11-14T00:00:00.000Z";
  const now = Date.parse(observedAt);
  const row = {
    name: "Van der Meer Elektro",
    website: "https://vandermeerelektro.nl",
    address: "Heereweg 12, Lisse",
    phone: "0252123456",
    email: "info@vandermeerelektro.nl",
    sourceCount: 1,
    matchNote: "Sponsor van FC Lisse",
    domainAgeYears: 10,
    riskFlags: [] as string[],
    hits: [
      {
        kind: "sport" as const,
        sourceName: "FC Lisse",
        url: "https://fclisse.nl/sponsors",
        relation: "sponsor",
        host: "fclisse.nl",
      },
    ],
  };

  it("gives a cache hit the same labels as the fresh card", () => {
    const fresh = cardFromFound({
      id: "11111111-1111-4111-8111-111111111111",
      row,
      place: "Lisse",
      tradeId: "electro",
      observedAt,
    });
    const stored = cardFromStoredFound(
      {
        id: "11111111-1111-4111-8111-111111111111",
        name: row.name,
        website_url: "https://vandermeerelektro.nl",
        address: row.address,
        phone: row.phone,
        email: row.email,
        partnerTrust: {
          status: "gevonden",
          tradeId: "electro",
          postcode4: "2161",
          score: 1,
          elementCodes: [],
          matchNote: row.matchNote,
          facts: foundFacts(row, observedAt),
        },
      },
      "Lisse",
      now,
    );
    assert.ok(fresh);
    assert.equal(fresh.status, stored?.status);
    assert.deepEqual(fresh.badges, stored?.badges);
    assert.equal(fresh.score, stored?.score);
    assert.deepEqual(fresh.evidence, stored?.evidence);
    assert.equal(fresh.status, "lokaal_verbonden");
    assert.ok(fresh.badges.includes("domein_geverifieerd"));
    assert.equal(fresh.score, 2);
  });

  it("ties each badge to the fact that earned it", () => {
    const local = derivePublicCard({
      facts: [
        {
          kind: "local_org",
          sourceUrl: "https://fclisse.nl/sponsors",
          sourceName: "FC Lisse",
          observedAt,
          expiresAt: "2027-02-14T00:00:00.000Z",
          verification: "page_fetched",
        },
      ],
      now,
    });
    const branche = derivePublicCard({
      facts: [
        {
          kind: "branche",
          sourceUrl: "https://technieknederland.nl/leden",
          sourceName: "Techniek Nederland",
          observedAt,
          expiresAt: "2027-02-14T00:00:00.000Z",
          verification: "page_fetched",
        },
      ],
      now,
    });
    const rdap = derivePublicCard({
      facts: [
        {
          kind: "rdap",
          sourceUrl: "https://rdap.org/domain/example.nl",
          sourceName: "rdap.org",
          observedAt,
          expiresAt: "2027-02-14T00:00:00.000Z",
          verification: "rdap_confirmed",
          extra: { domainAgeYears: 5 },
        },
      ],
      now,
    });
    const matched = derivePublicCard({
      facts: [
        {
          kind: "website",
          sourceUrl: "https://example.nl",
          observedAt,
          expiresAt: "2027-02-14T00:00:00.000Z",
          verification: "page_fetched",
        },
      ],
      serviceMatched: true,
      now,
    });
    assert.equal(local?.status, "lokaal_verbonden");
    assert.ok(local?.badges.includes("lokaal_verbonden"));
    assert.equal(local?.badges.includes("branche_lid"), false);
    assert.equal(branche?.status, "lokaal_verbonden");
    assert.ok(branche?.badges.includes("branche_lid"));
    assert.equal(branche?.badges.includes("lokaal_verbonden"), false);
    assert.equal(rdap?.status, "geverifieerd");
    assert.ok(rdap?.badges.includes("domein_geverifieerd"));
    assert.equal(rdap?.badges.includes("lokaal_verbonden"), false);
    assert.ok(matched?.badges.includes("klus_match"));
    assert.equal(derivePublicCard({ facts: [], now }), null);
  });
});

describe("four-step Gemini review", () => {
  const candidates: GeminiCandidate[] = [
    {
      name: "Lokale Loodgieter",
      website: "https://lokale-loodgieter.example",
      address: "Dorpsstraat 1, Lisse",
      phone: "0252 123456",
      email: "",
    },
    {
      name: "Vakbedrijf Zonder Club",
      website: "https://vakbedrijf.example",
      address: "Lisse",
      phone: "085 1234567",
      email: "",
      riskFlags: ["085-nummer"],
    },
    {
      name: "Tussenpersoon",
      website: "https://tussenpersoon.example",
      address: "",
      phone: "",
      email: "",
    },
  ];

  const evidence: GeminiEvidenceResult = {
    companies: [
      {
        name: "Lokale Loodgieter",
        claims: [
          {
            observed_name: "Lokale Loodgieter",
            claim_type: "local_connection",
            outcome: "confirmed",
            source_url: "https://club.example/sponsors",
            source_name: "FC Lisse",
            note: "Sponsor van FC Lisse",
          },
          {
            observed_name: "Lokale Loodgieter",
            claim_type: "professional_connection",
            outcome: "confirmed",
            source_url: "https://vakregister.example/leden",
            source_name: "Vakregister",
            note: "Opgenomen in het officiële vakregister",
          },
        ],
      },
    ],
  };

  const review: GeminiReview = {
    companies: [
      {
        name: "Lokale Loodgieter",
        job_fit: true,
        location_checked: true,
        serves_private: true,
        keep: true,
        evidence_level: "strong",
        risk_flags: [],
        hard_reject_reason: null,
        summary: "Past bij de klus en is lokaal aangetroffen.",
        source_urls: ["https://lokale-loodgieter.example"],
      },
      {
        name: "Vakbedrijf Zonder Club",
        job_fit: true,
        location_checked: true,
        serves_private: true,
        keep: true,
        evidence_level: "limited",
        risk_flags: ["085-nummer"],
        hard_reject_reason: null,
        summary:
          "Klus en vestiging gecontroleerd; geen onafhankelijk lokaal verband gevonden.",
        source_urls: ["https://vakbedrijf.example"],
      },
      {
        name: "Tussenpersoon",
        job_fit: false,
        location_checked: false,
        serves_private: true,
        keep: false,
        evidence_level: "limited",
        risk_flags: ["offerteplatform"],
        hard_reject_reason: "tussenpersoon",
        summary: "Dit is een bemiddelaar.",
        source_urls: ["https://tussenpersoon.example"],
      },
    ],
  };

  it("accepts only cited landscape sources and rejects directories", () => {
    const filtered = filterLandscapeToCitations(
      {
        sources: [
          {
            id: "club",
            name: "FC Lisse",
            url: "https://club.example/sponsors",
            kind: "sports_club",
            scope: "local",
            place: "Lisse",
            listing_type: "sponsors",
            why_relevant: "Lokale sponsorlijst",
            observed_on: "2026-10-28",
          },
          {
            id: "directory",
            name: "Telefoonboek",
            url: "https://telefoonboek.nl/lisse",
            kind: "directory",
            scope: "local",
            place: "Lisse",
            listing_type: "search",
            why_relevant: "",
            observed_on: "2026-10-28",
          },
        ],
      },
      ["https://club.example/sponsors", "https://telefoonboek.nl/lisse"],
    );
    assert.deepEqual(
      filtered.sources.map((source) => source.id),
      ["club"],
    );
  });

  it("keeps a source map when one listing label is outside the five words", () => {
    const landscape = acceptLandscape({
      sources: [
        {
          id: "ov",
          name: "OV Zundert",
          url: "https://ov-zundert.example/leden",
          kind: "local_business_association",
          scope: "local",
          place: "Zundert",
          listing_type: "information",
          why_relevant: "Ledenlijst",
          observed_on: "2026-11-01",
        },
        {
          id: "broken",
          name: "",
          url: "not-a-url",
          kind: "sports_club",
          scope: "local",
        },
        {
          id: "club",
          name: "FC Zundert",
          url: "https://fc-zundert.example/sponsors",
          kind: "sports_club",
          scope: "local",
          listing_type: "sponsors",
        },
      ],
    });
    assert.deepEqual(
      landscape.sources.map((source) => [source.id, source.listing_type]),
      [
        ["ov", "search"],
        ["club", "sponsors"],
      ],
    );
  });

  it("removes evidence claims that were not web-cited", () => {
    const filtered = filterEvidenceToCitations(evidence, [
      "https://club.example/sponsors",
    ]);
    assert.equal(filtered.companies.length, 1);
    assert.deepEqual(
      filtered.companies[0]?.claims.map((claim) => claim.claim_type),
      ["local_connection"],
    );
  });

  it("drops a service number and does not treat an unfetched page as local proof", () => {
    const found = reviewedGeminiCompanies(candidates, evidence, review);
    assert.deepEqual(
      found.map((company) => company.name),
      ["Lokale Loodgieter"],
    );
    const local = found[0]!;
    assert.equal(local.hits.length, 0);
    assert.equal(
      found.some((company) => company.name === "Tussenpersoon"),
      false,
    );
    const card = cardFromFound({
      id: "77777777-7777-4777-8777-777777777777",
      row: local,
      place: "Lisse",
      tradeId: "bath",
      observedAt: "2026-10-28T00:00:00.000Z",
    });
    assert.ok(card);
    assert.equal(card.status, "gevonden");
    assert.equal(card.evidence.length, 0);
    assert.equal(card.badges.includes("lokaal_verbonden"), false);
  });

  it("merges source candidates by host or folded name", () => {
    const merged = mergeGeminiCandidates(
      [candidates[0]!],
      [
        { ...candidates[0]!, name: "Lokale Loodgieter B.V." },
        {
          name: "Nieuw Bronbedrijf",
          website: "https://nieuw.example",
          address: "Lisse",
          phone: "",
          email: "",
        },
      ],
    );
    assert.deepEqual(
      merged.map((company) => company.name),
      ["Lokale Loodgieter", "Nieuw Bronbedrijf"],
    );
  });

  it("restores the staged payload and accumulated token usage", () => {
    const payload = readGeminiPayload({
      route: "gemini-found",
      requestId: "r1",
      placeLabel: "Lisse",
      tradeId: "bath",
      elementCodes: [],
      jobText: "buitenkraan",
      stage: "sourceCandidates",
      candidates,
      landscape: { sources: [] },
      evidence,
      review,
      tokenUsage: { promptTokens: 3000, completionTokens: 4000, totalTokens: 7000 },
      found: [],
      drops: [],
      findSkips: [],
      fromCache: false,
      progress: [],
    });
    assert.equal(payload?.stage, "sourceCandidates");
    assert.equal(payload?.tokenUsage.totalTokens, 7000);
  });
});

describe("three companies by source quality", () => {
  it("keeps a local source ahead of a firm that only has a website and an earlier name", () => {
    const ranked = rankFound([
      {
        name: "AAA Alleen Site",
        website: "https://aaa.example",
        sourceCount: 1,
        matchNote: "Website.",
        hits: [{ kind: "website" }],
      },
      {
        name: "Zundert Club",
        website: "https://zzz.example",
        sourceCount: 1,
        matchNote: "Lid van de plaatselijke vereniging.",
        hits: [{ kind: "ov" }],
      },
    ]);
    assert.deepEqual(
      ranked.map((company) => company.name),
      ["Zundert Club", "AAA Alleen Site"],
    );
  });
});

type MemoryRow = {
  id: string;
  request_id: string;
  status: string;
  payload: Record<string, unknown>;
  public_result: unknown;
};

function memoryAdmin(initial: MemoryRow) {
  let row: MemoryRow = {
    ...initial,
    payload: { ...initial.payload },
  };
  const admin = {
    from() {
      return {
        select() {
          return {
            eq() {
              return {
                maybeSingle: async () => ({
                  data: { ...row, payload: { ...row.payload } },
                  error: null,
                }),
              };
            },
          };
        },
        update(patch: Record<string, unknown>) {
          return {
            eq: async () => {
              row = {
                ...row,
                status: String(patch.status ?? row.status),
                payload: (patch.payload ?? row.payload) as Record<string, unknown>,
                public_result: patch.public_result ?? null,
              };
              return { error: null };
            },
          };
        },
      };
    },
  };
  return { admin: admin as never, read: () => row };
}

function geminiJob(stage: string, extra: Record<string, unknown> = {}): MemoryRow {
  return {
    id: "11111111-1111-4111-8111-111111111111",
    request_id: "req-zundert",
    status: "running",
    public_result: null,
    payload: {
      route: "gemini-found",
      requestId: "req-zundert",
      placeLabel: "Zundert",
      postcode4: "4881",
      tradeId: "solar",
      elementCodes: [],
      jobText: "zonnepanelen",
      lat: 51.47,
      lon: 4.66,
      stage,
      startedAt: new Date().toISOString(),
      candidates: [],
      landscape: { sources: [] },
      evidence: { companies: [] },
      review: { companies: [] },
      tokenUsage: { promptTokens: 0, completionTokens: 0, totalTokens: 0 },
      found: [],
      drops: [],
      fromCache: false,
      progress: [],
      ...extra,
    },
  };
}

describe("watertight shortlist", () => {
  const snepvangers = {
    name: "Snepvangers Installatiewerken",
    website: "https://snepvangers-installatiewerken.nl",
    address: "Rustenburgstraat 6B, 4881 DN Zundert",
    phone: "076 597 7125",
    email: "info@snepvangers-installatiewerken.nl",
  };
  const hanvos = {
    name: "HanVos Warmtepomp",
    website: "https://hanvoswarmtepomp.nl/warmtepomp-zundert",
    address: "Breda (regio Zundert)",
    phone: "085 303 7272",
    email: "info@hanvosinstallaties.nl",
  };

  it("publishes one stored firm and keeps searching until there are three", () => {
    assert.equal(lookupFoundOutcome(0), "find");
    assert.equal(lookupFoundOutcome(1), "fill");
    assert.equal(lookupFoundOutcome(2), "fill");
    assert.equal(lookupFoundOutcome(3), "ready");
  });

  it("drops 085 and 088 and keeps a 076 and a 06", () => {
    const gated = applyShortlistGates({
      place: "Zundert",
      domainAgeByHost: {},
      candidates: [
        hanvos,
        { ...snepvangers, name: "Alleen 088", phone: "088 123 4567", website: "https://alleen088.example" },
        snepvangers,
        {
          name: "Mobiele Loodgieter",
          website: "https://mobiel.example",
          address: "Molenstraat 4, Zundert",
          phone: "06 12345678",
          email: "info@mobiel.example",
        },
      ],
    });
    assert.deepEqual(
      gated.kept.map((company) => company.name),
      ["Snepvangers Installatiewerken", "Mobiele Loodgieter"],
    );
    assert.equal(gated.kept[0]?.phone, "076 597 7125");
    assert.equal(gated.kept[1]?.phone, "06 12345678");
    const mixed = chooseListedPhone("085 303 7272 of 076 597 7125");
    assert.equal(mixed.serviceOnly, false);
    assert.equal(mixed.phone, "0765977125");
    assert.ok(gated.dropped.some((line) => line.startsWith("HanVos Warmtepomp")));
    assert.ok(gated.dropped.some((line) => line.startsWith("Alleen 088")));
  });

  it("drops a place landing page and a review cannot put it back", () => {
    const landing = {
      ...hanvos,
      phone: "076 597 7100",
      email: "info@hanvoswarmtepomp.nl",
    };
    const gated = applyShortlistGates({
      place: "Zundert",
      domainAgeByHost: { "hanvoswarmtepomp.nl": 12, "snepvangers-installatiewerken.nl": 12 },
      candidates: [hanvos, landing, snepvangers],
    });
    assert.deepEqual(gated.kept.map((company) => company.name), ["Snepvangers Installatiewerken"]);
    const noted = annotateFoundReview(gated.kept, {
      companies: [
        {
          name: "HanVos Warmtepomp",
          job_fit: true,
          location_checked: true,
          serves_private: true,
          keep: true,
          evidence_level: "strong",
          risk_flags: [],
          hard_reject_reason: null,
          summary: "Een gladde lokale pagina.",
          source_urls: ["https://hanvoswarmtepomp.nl/warmtepomp-zundert"],
        },
      ],
    });
    assert.equal(
      noted.some((company) => company.name === "HanVos Warmtepomp"),
      false,
    );
  });

  it("does not let an own site or a directory raise the score", () => {
    const card = cardFromFound({
      id: "99999999-9999-4999-8999-999999999999",
      place: "Zundert",
      tradeId: "hvac",
      observedAt: "2026-11-01T13:42:24.719Z",
      row: {
        ...snepvangers,
        sourceCount: 3,
        listing: "geverifieerd",
        matchNote: "Installatiebedrijf in Zundert.",
        hits: [
          {
            kind: "website",
            sourceName: "snepvangers-installatiewerken.nl",
            url: "https://snepvangers-installatiewerken.nl/",
            relation: "Eigen site",
            host: "snepvangers-installatiewerken.nl",
          },
          {
            kind: "website",
            sourceName: "compadex.com",
            url: "https://www.compadex.com/nl/businesses/nl/snepvangers-installatiewerken",
            relation: "Directory",
            host: "compadex.com",
          },
          {
            kind: "website",
            sourceName: "warmtepompplek.nl",
            url: "https://www.warmtepompplek.nl/bedrijf/snepvangers-installatiewerken-5071/",
            relation: "Directory",
            host: "warmtepompplek.nl",
          },
        ],
      },
    });
    assert.ok(card);
    assert.equal(card.score, 0.9);
    assert.equal(card.status, "gevonden");
    assert.equal(card.evidence.length, 0);
    assert.equal(card.badges.includes("lokaal_verbonden"), false);
    assert.equal(card.badges.includes("domein_geverifieerd"), false);
  });

  it("badges a fetched club page and keeps a firm when that page is missing", () => {
    const gated = applyShortlistGates({
      place: "Zundert",
      domainAgeByHost: { "snepvangers-installatiewerken.nl": null },
      candidates: [snepvangers],
    });
    const plain = attachVerifiedLocalHits(gated.kept, []);
    assert.equal(plain.length, 1);
    assert.equal(plain[0]?.hits.length, 0);
    const proved = attachVerifiedLocalHits(gated.kept, [
      {
        name: "Snepvangers Installatiewerken",
        hits: [
          {
            kind: "sport",
            sourceName: "FC Zundert",
            url: "https://fczundert.nl/sponsors",
            relation: "Sponsor van FC Zundert",
            host: "fczundert.nl",
          },
        ],
      },
    ]);
    const card = cardFromFound({
      id: "99999999-9999-4999-8999-999999999991",
      row: proved[0]!,
      place: "Zundert",
      tradeId: "hvac",
      observedAt: "2026-11-01T13:42:24.719Z",
    });
    assert.ok(card);
    assert.equal(card.status, "lokaal_verbonden");
    assert.deepEqual(
      card.evidence.map((item) => item.url),
      ["https://fczundert.nl/sponsors"],
    );
    assert.equal(card.score, 1.6);
    assert.equal(citedLocalHits(snepvangers, { sources: [], companies: [] }).length, 0);
  });

  it("drops a young domain without a street and keeps an unknown age with a 076 and a street as gevonden", () => {
    const young = applyShortlistGates({
      place: "Zundert",
      domainAgeByHost: { "nieuw.example": 1 },
      candidates: [
        {
          name: "Nieuw Zonder Adres",
          website: "https://nieuw.example",
          address: "Zundert",
          phone: "076 111 2233",
          email: "info@nieuw.example",
        },
      ],
    });
    assert.equal(young.kept.length, 0);
    assert.ok(young.dropped[0]?.includes("young domain"));
    const unknown = applyShortlistGates({
      place: "Zundert",
      domainAgeByHost: { "snepvangers-installatiewerken.nl": null },
      candidates: [snepvangers],
    });
    assert.equal(unknown.kept.length, 1);
    assert.equal(unknown.kept[0]?.listing, "gevonden");
    const youngLocal = applyShortlistGates({
      place: "Zundert",
      domainAgeByHost: { "snepvangers-installatiewerken.nl": 1 },
      candidates: [snepvangers],
    });
    assert.equal(youngLocal.kept[0]?.listing, "gevonden");
  });

  it("does not treat the company's own page as a local association", () => {
    const card = cardFromStoredFound(
      {
        id: "12121212-1212-4212-8212-121212121212",
        name: "Kroon Energie Lisse",
        website_url: "https://kroonenergie.nl",
        phone: "0252 823079",
        email: "info@kroonenergie.nl",
        partnerTrust: {
          status: "gevonden",
          tradeId: "solar",
          postcode4: "2161",
          score: 1,
          elementCodes: [],
          matchNote: "Echte lokale vestiging in Lisse.",
          facts: [
            {
              kind: "ov",
              sourceUrl: "https://kroonenergie.nl/contact-kroon-energie-lisse/",
              sourceName: "Kroon Energie",
              observedAt: "2026-10-30T12:14:30.631Z",
              expiresAt: "2027-01-28T12:14:30.631Z",
            },
            {
              kind: "website",
              sourceUrl: "https://kroonenergie.nl/",
              sourceName: "kroonenergie.nl",
              observedAt: "2026-10-30T12:14:30.631Z",
              expiresAt: "2027-01-28T12:14:30.631Z",
            },
          ],
        },
      },
      "Lisse",
    );
    assert.equal(card?.status, "gevonden");
    assert.equal(card?.badges.includes("lokaal_verbonden"), false);
    assert.equal(card?.evidence.length, 0);
  });
});

describe("one search phase per invocation", () => {
  const store = new Proxy(
    {},
    { get: () => () => Promise.reject(new Error("no stored firms")) },
  );

  it("finds and verifies in one slice, then waits for review when the evidence is thin", async () => {
    const memory = memoryAdmin(geminiJob("find"));
    const result = await runGeminiFoundSlice({
      admin: memory.admin,
      store: store as never,
      cells: {} as never,
      jobId: "11111111-1111-4111-8111-111111111111",
      screenSites: async (candidates) => ({
        candidates: [...candidates],
        drops: [],
        filled: 0,
        contactOnly: 0,
      }),
      readDomainAge: async () => null,
      findCompanies: async () => ({
        companies: [
          {
            name: "JEZ de Jong Electro Zundert V.O.F.",
            website: "http://jez-electro.nl",
            address: "Zundert",
            phone: "+31765975861",
            email: "",
          },
          {
            name: "AAA Alleen Site",
            website: "https://aaa.example",
            address: "",
            phone: "",
            email: "",
          },
        ],
        skipped: [],
        raw: "",
        parsed: true,
        usage: { promptTokens: 1, completionTokens: 1, totalTokens: 2 },
        cutOff: false,
        citations: ["https://jez-electro.nl/"],
      }),
    });
    const saved = memory.read();
    assert.equal(result.continue, true);
    assert.equal(result.lock, undefined);
    assert.equal(saved.status, "running");
    assert.equal(saved.payload.stage, "fill");
    assert.equal(saved.payload.lock, undefined);
    assert.equal((saved.payload.candidates as unknown[]).length, 2);
    assert.equal((saved.payload.found as unknown[]).length, 2);
    assert.equal(saved.public_result, null);
    assert.deepEqual(saved.payload.findCitations, ["https://jez-electro.nl/"]);
  });

  it("runs the site check on the next invocation and publishes a stored review", async () => {
    const foundJob = memoryAdmin(geminiJob("check", {
      candidates: [
        {
          name: "JEZ de Jong Electro Zundert V.O.F.",
          website: "http://jez-electro.nl",
          address: "Zundert",
          phone: "+31765975861",
          email: "info@jez-electro.nl",
        },
      ],
    }));
    const checked = await runGeminiFoundSlice({
      admin: foundJob.admin,
      store: store as never,
      cells: {} as never,
      jobId: "11111111-1111-4111-8111-111111111111",
      screenSites: async (candidates) => ({
        candidates: [...candidates],
        drops: [],
        filled: 0,
        contactOnly: 0,
      }),
      readDomainAge: async () => null,
    });
    assert.equal(checked.continue, true);
    assert.equal(foundJob.read().payload.stage, "review");
    assert.equal(foundJob.read().payload.lock, undefined);
    assert.equal(foundJob.read().public_result, null);
    assert.equal(
      (foundJob.read().payload.found as { name?: string }[])[0]?.name,
      "JEZ de Jong Electro Zundert V.O.F.",
    );

    const held = memoryAdmin(geminiJob("store", {
      found: [
        {
          name: "JEZ de Jong Electro Zundert V.O.F.",
          website: "http://jez-electro.nl",
          address: "Zundert",
          phone: "+31765975861",
          email: "info@jez-electro.nl",
          sourceCount: 1,
          matchNote: "Lokaal elektrobedrijf.",
          hits: [
            {
              kind: "website",
              sourceName: "jez-electro.nl",
              url: "https://jez-electro.nl/",
              relation: "site",
              host: "jez-electro.nl",
            },
          ],
          jobFit: true,
          locationChecked: true,
          evidenceLevel: "limited",
        },
      ],
    }));
    const listed = await releaseHeldSearch({
      admin: held.admin,
      store: store as never,
      cells: {} as never,
      job: {
        id: held.read().id,
        status: held.read().status,
        payload: held.read().payload,
      },
    });
    assert.equal(listed?.companies.length, 1);
    assert.equal(listed?.companies[0]?.name, "JEZ de Jong Electro Zundert V.O.F.");
    assert.equal(held.read().status, "ready");
  });

  it("keeps a stored firm off the partner list while the live search continues", async () => {
    const expires = new Date(Date.now() + 86_400_000).toISOString();
    const store = {
      listMissions: async () => [{ id: "m1", subsector: "local-network", notes: "" }],
      listByMission: async () => [
        {
          id: "22222222-2222-4222-8222-222222222222",
          name: "Snepvangers Installatiewerken",
          website_url: "https://snepvangers-installatiewerken.nl",
          phone: "0765977125",
          email: "info@snepvangers-installatiewerken.nl",
          partnerTrust: {
            status: "gevonden",
            tradeId: "hvac",
            postcode4: "4881",
            score: 1,
            elementCodes: [],
            matchNote: "Installatiebedrijf in Zundert.",
            facts: [
              {
                kind: "website",
                sourceUrl: "https://snepvangers-installatiewerken.nl/",
                sourceName: "snepvangers-installatiewerken.nl",
                observedAt: new Date().toISOString(),
                expiresAt: expires,
              },
            ],
          },
        },
      ],
    };
    const memory = memoryAdmin(geminiJob("lookup", { tradeId: "hvac", placeLabel: "Zundert", postcode4: "4881" }));
    const result = await runGeminiFoundSlice({
      admin: memory.admin,
      store: store as never,
      cells: {} as never,
      jobId: "11111111-1111-4111-8111-111111111111",
    });
    const saved = memory.read();
    assert.equal(result.continue, true);
    assert.equal(saved.status, "running");
    assert.equal(saved.payload.stage, "find");
    assert.equal(saved.payload.fromCache, true);
    assert.equal(saved.public_result, null);
    assert.ok(
      (saved.payload.progress as string[]).some((line) =>
        line.includes("Found 1 stored companies"),
      ),
    );
  });

  it("skips a stored company that misses a strict service match and keeps searching", async () => {
    const expires = new Date(Date.now() + 86_400_000).toISOString();
    const store = {
      listMissions: async () => [{ id: "m1", subsector: "local-network", notes: "" }],
      listByMission: async () => [
        {
          id: "12121212-1212-4212-8212-121212121212",
          name: "Snepvangers Installatiewerken",
          website_url: "https://snepvangers-installatiewerken.nl",
          email: "info@snepvangers-installatiewerken.nl",
          partnerTrust: {
            status: "gevonden",
            tradeId: "hvac",
            postcode4: "4881",
            score: 1,
            elementCodes: [],
            serviceMatch: { matched: false, keywordsChecked: ["warmtepomp"] },
            facts: [
              {
                kind: "website",
                sourceUrl: "https://snepvangers-installatiewerken.nl/",
                observedAt: new Date().toISOString(),
                expiresAt: expires,
                verification: "page_fetched",
              },
            ],
          },
        },
      ],
    };
    const memory = memoryAdmin(
      geminiJob("lookup", {
        tradeId: "hvac",
        placeLabel: "Zundert",
        postcode4: "4881",
        strictServiceMatch: true,
      }),
    );
    const result = await runGeminiFoundSlice({
      admin: memory.admin,
      store: store as never,
      cells: {} as never,
      jobId: "11111111-1111-4111-8111-111111111111",
    });
    const saved = memory.read();
    assert.equal(result.continue, true);
    assert.equal(saved.payload.stage, "find");
    assert.equal(saved.public_result, null);
  });

  it("keeps searching for a cv-ketel job when the stored firms are airco sponsors", async () => {
    const expires = new Date(Date.now() + 86_400_000).toISOString();
    const airco = (id: string, name: string, host: string) => ({
      id,
      name,
      website_url: `https://${host}`,
      email: `info@${host}`,
      partnerTrust: {
        status: "gevonden",
        tradeId: "hvac",
        postcode4: "2161",
        score: 1,
        elementCodes: [] as string[],
        serviceMatch: { matched: true, keywordsChecked: ["airco", "filters", "reinigen"] },
        facts: [
          {
            kind: "website",
            sourceUrl: `https://${host}/`,
            observedAt: new Date().toISOString(),
            expiresAt: expires,
            verification: "page_fetched",
          },
        ],
      },
    });
    const store = {
      listMissions: async () => [{ id: "m1", subsector: "local-network", notes: "" }],
      listByMission: async () => [
        airco("12121212-1212-4212-8212-121212121211", "Airco Bollenstreek", "aircobollenstreek.nl"),
        airco("12121212-1212-4212-8212-121212121212", "Pro-Airco", "pro-airco.nl"),
        airco("12121212-1212-4212-8212-121212121213", "Kroon Energie", "kroonenergie.nl"),
      ],
    };
    const memory = memoryAdmin(
      geminiJob("lookup", {
        tradeId: "hvac",
        placeLabel: "Lisse",
        postcode4: "2161",
        jobText: "Heating CV ketel, yearly routine",
      }),
    );
    const result = await runGeminiFoundSlice({
      admin: memory.admin,
      store: store as never,
      cells: {} as never,
      jobId: "11111111-1111-4111-8111-111111111111",
    });
    const saved = memory.read();
    assert.equal(result.continue, true);
    assert.equal(saved.payload.stage, "find");
    assert.equal(saved.public_result, null);
    assert.ok(
      (saved.payload.progress as string[]).some((line) => line.includes("do not match this job")),
    );
  });

  it("returns stored firms when the live search keeps nobody, and no_results when nothing is stored", async () => {
    const expires = new Date(Date.now() + 86_400_000).toISOString();
    const store = {
      listMissions: async () => [{ id: "m1", subsector: "local-network", notes: "" }],
      listByMission: async () => [
        {
          id: "22222222-2222-4222-8222-222222222222",
          name: "Snepvangers Installatiewerken",
          website_url: "https://snepvangers-installatiewerken.nl",
          phone: "0765977125",
          email: "info@snepvangers-installatiewerken.nl",
          partnerTrust: {
            status: "gevonden",
            tradeId: "hvac",
            postcode4: "4881",
            score: 1,
            elementCodes: [],
            matchNote: "Installatiebedrijf in Zundert.",
            facts: [
              {
                kind: "website",
                sourceUrl: "https://snepvangers-installatiewerken.nl/",
                sourceName: "snepvangers-installatiewerken.nl",
                observedAt: new Date().toISOString(),
                expiresAt: expires,
              },
            ],
          },
        },
      ],
    };
    const emptyFind = async () => ({
      companies: [],
      skipped: [],
      raw: "",
      parsed: true,
      usage: { promptTokens: 1, completionTokens: 1, totalTokens: 2 },
      cutOff: false,
    });
    const withStore = memoryAdmin(geminiJob("find", { tradeId: "hvac", placeLabel: "Zundert", postcode4: "4881" }));
    const searching = await runGeminiFoundSlice({
      admin: withStore.admin,
      store: store as never,
      cells: {} as never,
      jobId: "11111111-1111-4111-8111-111111111111",
      findCompanies: emptyFind,
    });
    assert.equal(searching.continue, true);
    assert.equal(withStore.read().payload.stage, "fill");
    const kept = await runGeminiFoundSlice({
      admin: withStore.admin,
      store: store as never,
      cells: {} as never,
      jobId: "11111111-1111-4111-8111-111111111111",
      findCompanies: emptyFind,
    });
    const keptSaved = withStore.read();
    const keptPublic = keptSaved.public_result as { companies?: unknown[]; fromCache?: boolean };
    assert.equal(kept.continue, false);
    assert.equal(keptSaved.status, "ready");
    assert.equal(keptPublic.fromCache, true);
    assert.equal(keptPublic.companies?.length, 1);

    const withoutStore = memoryAdmin(geminiJob("find"));
    const stillSearching = await runGeminiFoundSlice({
      admin: withoutStore.admin,
      store: store as never,
      cells: {} as never,
      jobId: "11111111-1111-4111-8111-111111111111",
      findCompanies: emptyFind,
    });
    assert.equal(stillSearching.continue, true);
    const none = await runGeminiFoundSlice({
      admin: withoutStore.admin,
      store: store as never,
      cells: {} as never,
      jobId: "11111111-1111-4111-8111-111111111111",
      findCompanies: emptyFind,
    });
    assert.equal(none.continue, false);
    assert.equal(withoutStore.read().status, "no_results");
    const emptyPublic = withoutStore.read().public_result as { companies?: unknown[] };
    assert.equal(emptyPublic.companies?.length, 0);
  });
});

const KROON_CONTACT = `
  <a href="mailto:info@kroonenergie.nl?subject=Offerte">mail</a>
  <p>Heereweg 337A, 2161 BL Lisse T: 0252 – 823 079 E: info@kroonenergie.nl</p>
  <img src="https://kroonenergie.nl/logo.png" />
  <script>Sentry.init({dsn:"https://abc@sentry.io/1"})</script>
`;

describe("site contact", () => {
  it("reads the public address on the Kroon contact page and ignores trackers", () => {
    assert.deepEqual(emailsInPage(KROON_CONTACT), ["info@kroonenergie.nl"]);
  });

  it("reads an obfuscated address and a same-site contact link", () => {
    const html = `<a href="/contact-kroon-energie-lisse/">Contact</a> info (at) kroonenergie.nl`;
    assert.deepEqual(emailsInPage(html), ["info@kroonenergie.nl"]);
    assert.equal(
      sameHostContactUrl(html, "https://kroonenergie.nl/"),
      "https://kroonenergie.nl/contact-kroon-energie-lisse/",
    );
  });

  it("keeps a model address until the company domain shows a different one", () => {
    assert.equal(
      chooseSiteEmail({
        found: ["info@hommabv.nl"],
        ownHost: "homma.nl",
        current: "info@hommabv.nl",
      }),
      "info@hommabv.nl",
    );
    assert.equal(
      chooseSiteEmail({
        found: ["info@kroonenergie.nl", "sales@kroonenergie.nl"],
        ownHost: "kroonenergie.nl",
        current: "",
      }),
      "info@kroonenergie.nl",
    );
    assert.equal(
      chooseSiteEmail({
        found: ["info@kroonenergie.nl"],
        ownHost: "kroonenergie.nl",
        current: "someone@gmail.com",
      }),
      "info@kroonenergie.nl",
    );
  });

  it("fills an empty email from the cited contact page", async () => {
    const kroon: GeminiCandidate = {
      name: "Kroon Energie Lisse",
      website: "http://kroonenergie.nl",
      address: "Heereweg 337A, 2161 BL Lisse",
      phone: "+31252823079",
      email: "",
    };
    const evidence: GeminiEvidenceResult = {
      companies: [
        {
          name: "Kroon Energie Lisse",
          claims: [
            {
              observed_name: "Kroon Energie",
              claim_type: "identity",
              outcome: "confirmed",
              source_url: "https://kroonenergie.nl/contact-kroon-energie-lisse/",
              source_name: "kroonenergie.nl",
              note: "Contactpagina bevestigt adres en telefoon.",
            },
          ],
        },
      ],
    };
    const result = await fillCandidateContacts([kroon], evidence, async (url) => ({
      url,
      ok: true,
      status: 200,
      html: KROON_CONTACT,
      text: "info@kroonenergie.nl",
    }));
    assert.equal(result.filled, 1);
    assert.equal(result.candidates[0]?.email, "info@kroonenergie.nl");
    assert.equal(result.candidates[0]?.contactUrl, undefined);
  });

  it("keeps the contact page when the site shows no address", async () => {
    const firm: GeminiCandidate = {
      name: "Zonder Mail",
      website: "https://zonder.example",
      address: "Lisse",
      phone: "0252123456",
      email: "",
    };
    const result = await fillCandidateContacts([firm], { companies: [] }, async (url) => ({
      url,
      ok: true,
      status: 200,
      html: `<a href="/contact/">Contact</a><p>Bel ons</p>`,
      text: "Bel ons",
    }));
    assert.equal(result.filled, 0);
    assert.equal(result.contactOnly, 1);
    assert.equal(result.candidates[0]?.email, "");
    assert.equal(result.candidates[0]?.contactUrl, "https://zonder.example/contact/");
  });

  it("publishes the contact page on the card only when the email is missing", () => {
    const row = {
      name: "Kroon Energie Lisse",
      website: "http://kroonenergie.nl",
      address: "Heereweg 337A",
      phone: "+31252823079",
      email: "",
      contactUrl: "https://kroonenergie.nl/contact-kroon-energie-lisse/",
      sourceCount: 1,
      matchNote: "Lokaal zonne-energiebedrijf.",
      hits: [
        {
          kind: "website" as const,
          sourceName: "kroonenergie.nl",
          url: "https://kroonenergie.nl/",
          relation: "Contactpagina",
          host: "kroonenergie.nl",
        },
      ],
    };
    const card = cardFromFound({
      id: "88888888-8888-4888-8888-888888888888",
      row,
      place: "Lisse",
      tradeId: "solar",
      observedAt: "2026-10-31T00:00:00.000Z",
    });
    assert.ok(card);
    assert.equal(card.email, undefined);
    assert.equal(card.contactUrl, "https://kroonenergie.nl/contact-kroon-energie-lisse/");
    const withEmail = cardFromFound({
      id: "88888888-8888-4888-8888-888888888888",
      row: { ...row, email: "info@kroonenergie.nl" },
      place: "Lisse",
      tradeId: "solar",
      observedAt: "2026-10-31T00:00:00.000Z",
    });
    assert.ok(withEmail);
    assert.equal(withEmail.email, "info@kroonenergie.nl");
    assert.equal(withEmail.contactUrl, undefined);
  });
});

describe("place roster read", () => {
  function rosterAdmin(payload: unknown, error: { message: string } | null = null) {
    return {
      from() {
        return {
          select() {
            return {
              eq() {
                return {
                  maybeSingle: async () => ({
                    data: error ? null : { payload },
                    error,
                  }),
                };
              },
            };
          },
        };
      },
    } as never;
  }

  it("counts organisations only while the roster is still fresh", async () => {
    const fresh = await readPlaceRoster(
      rosterAdmin({
        postcode4: "2161",
        placeLabel: "Lisse",
        builtAt: "2026-11-01T00:00:00.000Z",
        expiresAt: "2999-01-01T00:00:00.000Z",
        organizations: [
          { id: "fc", name: "FC Lisse", url: "https://fclisse.nl", kind: "sport" },
        ],
      }),
      "2161",
    );
    assert.deepEqual(fresh, { fresh: true, organizations: 1 });
    const expired = await readPlaceRoster(
      rosterAdmin({
        postcode4: "2161",
        builtAt: "2020-01-01T00:00:00.000Z",
        expiresAt: "2020-04-01T00:00:00.000Z",
        organizations: [
          { id: "fc", name: "FC Lisse", url: "https://fclisse.nl", kind: "sport" },
        ],
      }),
      "2161",
    );
    assert.deepEqual(expired, { fresh: false, organizations: 0 });
    const missing = await readPlaceRoster(rosterAdmin(null, { message: "relation does not exist" }), "2161");
    assert.deepEqual(missing, { fresh: false, organizations: 0 });
  });
});

describe("find, verify and store", () => {
  const observedAt = "2026-11-14T12:00:00.000Z";
  const phoneOnly = {
    name: "Jansen Loodgieters",
    website: "",
    address: "Heereweg 4, Lisse",
    phone: "0252411111",
    email: "",
    localMention: {
      organization: "FC Lisse",
      kind: "sport" as const,
      role: "sponsor",
      sourceUrl: "https://fclisse.nl/sponsors",
    },
  };

  it("keeps pointers on a firm and drops a lead site, apart from the citation list", () => {
    const body = {
      companies: [
        {
          naam: "Jansen Loodgieters",
          website: "https://jansenloodgieters.nl",
          adres: "Heereweg 4, Lisse",
          telefoon: "0252411111",
          local_mention: {
            organisatie: "FC Lisse",
            kind: "sport",
            rol: "sponsor",
            source_url: "https://fclisse.nl/sponsors",
          },
          branche_membership: {
            organization: "Techniek Nederland",
            source_url: "https://technieknederland.nl/leden",
          },
        },
        {
          name: "Werkspot",
          website: "https://www.werkspot.nl/loodgieter",
          phone: "0612345678",
        },
      ],
      local_organizations: [
        {
          name: "FC Lisse",
          url: "https://fclisse.nl",
          kind: "sport",
          public_page: "https://fclisse.nl/sponsors",
        },
      ],
    };
    const reviewed = reviewFoundFirms(proposedCandidates(body));
    assert.equal(reviewed.kept.length, 1);
    assert.equal(reviewed.kept[0]?.localMention?.organization, "FC Lisse");
    assert.equal(reviewed.kept[0]?.localMention?.role, "sponsor");
    assert.equal(reviewed.kept[0]?.brancheMembership?.organization, "Techniek Nederland");
    assert.ok(reviewed.skipped.some((line) => line.includes("lead site")));
    assert.equal(proposedOrganizations(body)[0]?.publicPage, "https://fclisse.nl/sponsors");
  });

  it("keeps a firm without a site when the club page names it, and keeps a street and phone when it does not", async () => {
    const [named] = await confirmPointers([phoneOnly], new Set(), async () => ({
      url: "https://fclisse.nl/sponsors",
      ok: true,
      status: 200,
      html: "<p>Sponsor: Jansen Loodgieters</p>",
      text: "Sponsor: Jansen Loodgieters",
    }));
    assert.equal(named?.pointerVerified, true);
    const proved = dropWithoutProof(
      applyShortlistGates({ place: "Lisse", domainAgeByHost: {}, candidates: [named!] }).kept,
    );
    assert.equal(proved.kept.length, 1);
    const card = cardFromFound({
      id: "33333333-3333-4333-8333-333333333333",
      row: proved.kept[0]!,
      place: "Lisse",
      tradeId: "bath",
      observedAt,
    });
    assert.equal(card?.status, "lokaal_verbonden");
    assert.ok(card?.evidence.some((item) => item.kind === "local_org"));

    const [missed] = await confirmPointers([phoneOnly], new Set(), async () => ({
      url: "https://fclisse.nl/sponsors",
      ok: true,
      status: 200,
      html: "<p>Welkom bij de club</p>",
      text: "Welkom bij de club",
    }));
    const empty = dropWithoutProof(
      applyShortlistGates({ place: "Lisse", domainAgeByHost: {}, candidates: [missed!] }).kept,
    );
    assert.equal(empty.kept.length, 1);
    assert.equal(empty.kept[0]?.hits.length, 0);
    const plain = cardFromFound({
      id: "33333333-3333-4333-8333-333333333334",
      row: empty.kept[0]!,
      place: "Lisse",
      tradeId: "bath",
      observedAt,
    });
    assert.equal(plain?.status, "gevonden");
    assert.equal(plain?.evidence.length, 0);
  });

  it("sets klus_match from a homepage keyword and leaves the badge off without a hit", async () => {
    const page = async (text: string) => ({
      url: "https://jansenloodgieters.nl/",
      ok: true,
      status: 200,
      html: `<script type="application/ld+json">{"@type":"LocalBusiness","telephone":"0252411111","address":{"streetAddress":"Heereweg 4","postalCode":"2161 AB","addressLocality":"Lisse"}}</script>`,
      text,
    });
    const hit = await screenCandidateSites(
      [
        {
          name: "Jansen Loodgieters",
          website: "https://jansenloodgieters.nl",
          address: "",
          phone: "",
          email: "",
        },
      ],
      { companies: [] },
      async () => page("Jansen Loodgieters vervangt de groepenkast. KvK 12345678"),
      { keywords: ["groepenkast"] },
    );
    assert.equal(hit.candidates[0]?.serviceMatch?.matched, true);
    assert.ok(hit.candidates[0]?.serviceMatch?.snippet?.includes("groepenkast"));
    assert.equal(hit.candidates[0]?.kvkNumber, "12345678");
    assert.ok(hit.candidates[0]?.address.includes("Heereweg 4"));
    const matched = cardFromFound({
      id: "33333333-3333-4333-8333-333333333334",
      row: applyShortlistGates({
        place: "Lisse",
        domainAgeByHost: {},
        candidates: hit.candidates,
      }).kept[0]!,
      place: "Lisse",
      tradeId: "electro",
      observedAt,
    });
    assert.ok(matched?.badges.includes("klus_match"));

    const miss = await screenCandidateSites(
      [
        {
          name: "Jansen Loodgieters",
          website: "https://jansenloodgieters.nl",
          address: "Heereweg 4, Lisse",
          phone: "0252411111",
          email: "",
        },
      ],
      { companies: [] },
      async () => page("Jansen Loodgieters in Lisse"),
      { keywords: ["groepenkast"] },
    );
    assert.equal(miss.candidates[0]?.serviceMatch?.matched, false);
    const plain = cardFromFound({
      id: "33333333-3333-4333-8333-333333333335",
      row: applyShortlistGates({
        place: "Lisse",
        domainAgeByHost: {},
        candidates: miss.candidates,
      }).kept[0]!,
      place: "Lisse",
      tradeId: "electro",
      observedAt,
    });
    assert.equal(plain?.badges.includes("klus_match"), false);
  });

  it("does not fetch an opted-out page and does not turn it into a fact", async () => {
    let fetched = 0;
    const [row] = await confirmPointers(
      [phoneOnly],
      new Set(["fclisse.nl/sponsors"]),
      async () => {
        fetched += 1;
        throw new Error("opt-out page was fetched");
      },
    );
    assert.equal(fetched, 0);
    assert.equal(row?.pointerVerified, undefined);
    const proved = dropWithoutProof(
      applyShortlistGates({ place: "Lisse", domainAgeByHost: {}, candidates: [row!] }).kept,
    );
    assert.equal(proved.kept.length, 1);
    assert.equal(proved.kept[0]?.hits.length, 0);
  });

  it("removes a clear trade mismatch and keeps a review that gives no such reason", () => {
    const firm = {
      name: "Jansen Loodgieters",
      website: "https://jansenloodgieters.nl",
      address: "Heereweg 4, Lisse",
      phone: "0252411111",
      email: "",
      sourceCount: 1,
      matchNote: "Loodgieter in Lisse.",
      hits: [],
      domainAgeYears: null,
    };
    const verdict = {
      name: firm.name,
      job_fit: false,
      location_checked: true,
      serves_private: true,
      keep: false,
      evidence_level: "limited" as const,
      risk_flags: [] as string[],
      summary: "Past niet bij de klus.",
      source_urls: ["https://jansenloodgieters.nl/"],
    };
    const dropped = applyReviewDecision([firm], {
      companies: [{ ...verdict, hard_reject_reason: "clear_trade_mismatch" }],
    });
    assert.equal(dropped.kept.length, 0);
    assert.ok(dropped.dropped[0]?.includes("clear_trade_mismatch"));
    const held = applyReviewDecision([firm], {
      companies: [{ ...verdict, job_fit: true, hard_reject_reason: null }],
    });
    assert.equal(held.kept.length, 1);
    assert.ok(held.kept[0]?.riskFlags?.includes("review_hold"));
    const dutch = applyReviewDecision([firm], {
      companies: [
        {
          ...verdict,
          job_fit: true,
          hard_reject_reason: "Duidelijke vakmismatch: bandencentrum, geen airco-installateur",
        },
      ],
    });
    assert.equal(dutch.kept.length, 0);
    const unfit = applyReviewDecision([firm], {
      companies: [{ ...verdict, job_fit: false, hard_reject_reason: null }],
    });
    assert.equal(unfit.kept.length, 0);
    const card = cardFromFound({
      id: "33333333-3333-4333-8333-333333333336",
      row: held.kept[0]!,
      place: "Lisse",
      tradeId: "bath",
      observedAt,
    });
    assert.ok(card?.badges.includes("risicosignaal"));
  });

  it("adds only new organisations on a second find and keeps an opt-out", () => {
    const now = Date.parse("2026-11-14T00:00:00.000Z");
    const first = mergePlaceRoster({
      existing: null,
      postcode4: "2161",
      placeLabel: "Lisse",
      seeds: [
        {
          name: "FC Lisse",
          url: "https://fclisse.nl/sponsors",
          kind: "sport",
          publicPage: "https://fclisse.nl/sponsors",
        },
      ],
      memberships: [],
      now,
    });
    const opted = {
      ...first,
      organizations: first.organizations.map((org) => ({ ...org, optOut: true })),
    };
    const second = mergePlaceRoster({
      existing: opted,
      postcode4: "2161",
      seeds: [
        {
          name: "FC Lisse",
          url: "https://www.fclisse.nl/sponsors/",
          kind: "sport",
        },
        { name: "OV Lisse", url: "https://ovlisse.nl/", kind: "ov" },
      ],
      memberships: [
        {
          orgUrl: "https://fclisse.nl/sponsors",
          companyName: "Jansen Loodgieters",
          role: "sponsor",
        },
      ],
      now: now + 1000,
    });
    assert.equal(second.organizations.length, 2);
    const club = second.organizations.find((org) => org.name === "FC Lisse");
    assert.equal(club?.optOut, true);
    assert.equal(club?.sponsors.length, 1);
    assert.equal(second.organizations.find((org) => org.name === "OV Lisse")?.optOut, false);
    assert.equal(Date.parse(second.expiresAt) - (now + 1000), 90 * 24 * 60 * 60 * 1000);
  });

  it("lets a verified club page keep a young domain", () => {
    const young = applyShortlistGates({
      place: "Lisse",
      domainAgeByHost: { "nieuw.example": 1 },
      candidates: [
        {
          name: "Nieuw Met Club",
          website: "https://nieuw.example",
          address: "Lisse",
          phone: "",
          email: "",
          pointerVerified: true,
          verifiedHits: [
            {
              kind: "local_org",
              sourceName: "FC Lisse",
              url: "https://fclisse.nl/sponsors",
              relation: "sponsor",
              host: "fclisse.nl",
            },
          ],
        },
      ],
    });
    assert.equal(young.kept.length, 1);
    assert.equal(young.kept[0]?.hits[0]?.kind, "local_org");
  });

  it("keeps an empty local round and lets the fill round bring the citation list", async () => {
    let calls = 0;
    const memory = memoryAdmin(
      geminiJob("find", {
        tradeId: "electro",
        placeLabel: "Lisse",
        postcode4: "2161",
        jobText: "Groepenkast vervangen",
        context: {
          placeLabel: "Lisse",
          postcode4: "2161",
          lat: 52.25,
          lon: 4.55,
          tradeId: "electro",
          tradeLabel: "Elektriciens",
          elementCodes: [],
          jobText: "Groepenkast vervangen",
          serviceKeywords: ["groepenkast"],
        },
      }),
    );
    const findCompanies = async (args: {
      round?: string;
      serviceKeywords?: readonly string[];
      jobText?: string;
    }) => {
      calls += 1;
      if (calls === 1) {
        assert.equal(args.round, "local");
        assert.deepEqual(args.serviceKeywords ?? [], ["groepenkast"]);
        return {
          companies: [],
          skipped: [],
          raw: "",
          parsed: true,
          usage: { promptTokens: 1, completionTokens: 1, totalTokens: 2 },
          cutOff: false,
          citations: ["https://oude.example/"],
        };
      }
      assert.equal(args.round, "fill");
      assert.match(args.jobText ?? "", /Groepenkast/);
      return {
        companies: [
          {
            name: "Jansen Loodgieters",
            website: "https://jansenloodgieters.nl",
            address: "Heereweg 4, Lisse",
            phone: "0252411111",
            email: "",
          },
        ],
        skipped: [],
        raw: "",
        parsed: true,
        usage: { promptTokens: 1, completionTokens: 1, totalTokens: 2 },
        cutOff: false,
        citations: ["https://jansenloodgieters.nl/"],
        organizations: [
          {
            name: "FC Lisse",
            url: "https://fclisse.nl",
            kind: "sport" as const,
            publicPage: "https://fclisse.nl/sponsors",
          },
        ],
      };
    };
    const first = await runGeminiFoundSlice({
      admin: memory.admin,
      store: { listMissions: async () => [] } as never,
      cells: {} as never,
      jobId: "11111111-1111-4111-8111-111111111111",
      screenSites: async (candidates) => ({
        candidates: [...candidates],
        drops: [],
        filled: 0,
        contactOnly: 0,
      }),
      readDomainAge: async () => 12,
      findCompanies,
    });
    assert.equal(calls, 1);
    assert.equal(first.continue, true);
    assert.equal(memory.read().payload.stage, "fill");
    const second = await runGeminiFoundSlice({
      admin: memory.admin,
      store: { listMissions: async () => [] } as never,
      cells: {} as never,
      jobId: "11111111-1111-4111-8111-111111111111",
      screenSites: async (candidates) => ({
        candidates: [...candidates],
        drops: [],
        filled: 0,
        contactOnly: 0,
      }),
      readDomainAge: async () => 12,
      findCompanies,
    });
    const saved = memory.read();
    assert.equal(calls, 2);
    assert.equal(second.continue, false);
    assert.equal(saved.status, "ready");
    assert.equal(saved.payload.stage, "done");
    assert.deepEqual(saved.payload.findCitations, ["https://jansenloodgieters.nl/"]);
    assert.equal((saved.payload.localOrganizations as unknown[]).length, 1);
  });
});

describe("local round then fill", () => {
  const screenPassthrough = async (candidates: readonly GeminiCandidate[]) => ({
    candidates: [...candidates],
    drops: [] as string[],
    filled: 0,
    contactOnly: 0,
  });
  const clubPage = async () => ({
    url: "https://club.example/sponsors",
    ok: true,
    status: 200,
    html: "",
    text: "Lobbezoo is hoofdsponsor van v.v. Kagia. Airco Bollenstreek is sponsor van FC Lisse. Pro-Airco is sponsor van FC Lisse. Kroon Energie is sponsor van FC Lisse. Pieters Dakwerken is sponsor van FC Lisse.",
  });

  it("does not treat a function word as a job keyword", () => {
    const words = serviceKeywords({
      tradeId: "hvac",
      jobText: "Filters schoonmaken voor het koelseizoen",
      elementCodes: [],
    });
    assert.equal(words.includes("voor"), false);
    assert.ok(words.includes("filters"));
  });

  it("builds a find call that thinks and may read twenty pages", () => {
    const body = findCompletionBody([{ role: "user", content: "Lisse" }], {
      maxResults: 20,
      reasoning: true,
    });
    assert.equal((body.reasoning as { enabled: boolean }).enabled, true);
    assert.equal((body.plugins as { max_results: number }[])[0]?.max_results, 20);
    const fill = findMessages({
      place: "Lisse",
      tradeLabel: "Dakdekkers",
      jobText: "Lekkage plat dak repareren",
      round: "fill",
      excludeNames: ["Pieters Dakwerken"],
    });
    const user = fill[1]?.content ?? "";
    assert.match(user, /Lekkage plat dak repareren/);
    assert.match(user, /Pieters Dakwerken/);
    const local = findMessages({
      place: "Lisse",
      tradeLabel: "Installateurs W",
      jobText: "Airco filters reinigen",
      round: "local",
    });
    assert.match(local[1]?.content ?? "", /clubpagina hoeft de reparatie niet te noemen/i);
  });

  it("keeps a personal xs4all address and a 0252 number", () => {
    assert.equal(
      rejectPlaceLanding({
        website: "https://svr-aannemingsbedrijf.nl",
        email: "siemrijn@xs4all.nl",
        address: "Sassenheim",
        place: "Lisse",
      }),
      false,
    );
    assert.equal(chooseListedPhone("0252 798 230").serviceOnly, false);
    assert.equal(
      tradePlaceName({
        name: "Kroon Energie",
        website: "https://kroonenergie.nl",
        place: "Lisse",
        tradeWords: ["airco", "installateur"],
      }),
      false,
    );
  });

  it("publishes three airco sponsors and drops Airco Lisse without a club page", async () => {
    let calls = 0;
    const memory = memoryAdmin(
      geminiJob("find", {
        tradeId: "hvac",
        placeLabel: "Lisse",
        postcode4: "2161",
        jobText: "Airco filters reinigen voor het koelseizoen",
        context: {
          placeLabel: "Lisse",
          postcode4: "2161",
          lat: 52.25,
          lon: 4.55,
          tradeId: "hvac",
          tradeLabel: "Installateurs W",
          elementCodes: [],
          jobText: "Airco filters reinigen voor het koelseizoen",
          serviceKeywords: ["airco", "filters", "reinigen"],
        },
      }),
    );
    const result = await runGeminiFoundSlice({
      admin: memory.admin,
      store: { listMissions: async () => [] } as never,
      cells: {} as never,
      jobId: "11111111-1111-4111-8111-111111111111",
      screenSites: screenPassthrough,
      readDomainAge: async () => null,
      fetchMention: clubPage,
      findCompanies: async (args) => {
        calls += 1;
        assert.equal(args.round, "local");
        return {
          companies: [
            {
              name: "Lobbezoo",
              website: "https://lobbezoo.nl",
              address: "Vennestraat 54 E, 2161 LE Lisse",
              phone: "0252414836",
              email: "",
              localMention: {
                organization: "v.v. Kagia",
                kind: "sport" as const,
                role: "hoofdsponsor",
                sourceUrl: "https://kagia.nl/sponsors",
              },
            },
            {
              name: "Airco Bollenstreek",
              website: "https://aircobollenstreek.nl",
              address: "Meer en Duin 54T, 2163 HC Lisse",
              phone: "0252287000",
              email: "",
              localMention: {
                organization: "FC Lisse",
                kind: "sport" as const,
                role: "sponsor",
                sourceUrl: "https://fclisse.nl/sponsors",
              },
            },
            {
              name: "Pro-Airco",
              website: "https://pro-airco.nl",
              address: "Vennestraat 36J, 2161 LE Lisse",
              phone: "0252420370",
              email: "",
              localMention: {
                organization: "FC Lisse",
                kind: "sport" as const,
                role: "sponsor",
                sourceUrl: "https://fclisse.nl/pro-airco",
              },
            },
            {
              name: "Kroon Energie",
              website: "https://kroonenergie.nl",
              address: "Heereweg 337A, 2161 BL Lisse",
              phone: "0252411000",
              email: "",
              localMention: {
                organization: "FC Lisse",
                kind: "sport" as const,
                role: "sponsor",
                sourceUrl: "https://fclisse.nl/kroon",
              },
            },
            {
              name: "Airco Lisse",
              website: "https://aircolisse.com",
              address: "Heereweg 347, 2161 CA Lisse",
              phone: "0252798247",
              email: "",
            },
          ],
          skipped: [],
          raw: "",
          parsed: true,
          usage: { promptTokens: 1, completionTokens: 1, totalTokens: 2 },
          cutOff: false,
          citations: ["https://kagia.nl/sponsors"],
        };
      },
    });
    const held = memory.read();
    assert.equal(calls, 1);
    assert.equal(result.continue, true);
    assert.equal(held.status, "running");
    assert.equal(held.payload.stage, "fill");
    assert.equal(held.public_result, null);
    const filled = await runGeminiFoundSlice({
      admin: memory.admin,
      store: { listMissions: async () => [] } as never,
      cells: {} as never,
      jobId: "11111111-1111-4111-8111-111111111111",
      screenSites: screenPassthrough,
      readDomainAge: async () => null,
      fetchMention: clubPage,
      findCompanies: async (args) => {
        calls += 1;
        assert.equal(args.round, "fill");
        return {
          companies: [],
          skipped: [],
          raw: "",
          parsed: true,
          usage: { promptTokens: 0, completionTokens: 0, totalTokens: 0 },
          cutOff: false,
          citations: [],
        };
      },
    });
    const saved = memory.read();
    const published = saved.public_result as {
      companies?: { name?: string; status?: string; evidence?: { sourceName?: string }[]; badges?: string[] }[];
    };
    assert.equal(calls, 2);
    assert.equal(filled.continue, false);
    assert.equal(saved.status, "ready");
    assert.equal(saved.payload.stage, "done");
    assert.deepEqual(
      published.companies?.map((company) => company.name),
      ["Lobbezoo", "Airco Bollenstreek", "Pro-Airco"],
    );
    assert.equal(published.companies?.[0]?.status, "lokaal_verbonden");
    assert.equal(published.companies?.[0]?.evidence?.[0]?.sourceName, "v.v. Kagia");
    assert.equal(published.companies?.[1]?.evidence?.[0]?.sourceName, "FC Lisse");
    assert.equal(published.companies?.some((company) => company.badges?.includes("klus_match")), false);
    assert.ok((saved.payload.drops as string[]).some((line) => line.includes("Airco Lisse")));
  });

  it("fills a missing website only when the page names the firm", async () => {
    const memory = memoryAdmin(geminiJob("fill", { placeLabel: "Zundert", postcode4: "4881" }));
    let asked: string[] = [];
    const result = await runGeminiFoundSlice({
      admin: memory.admin,
      store: { listMissions: async () => [] } as never,
      cells: {} as never,
      jobId: "11111111-1111-4111-8111-111111111111",
      screenSites: screenPassthrough,
      readDomainAge: async () => null,
      findCompanies: async () => ({
        companies: [
          {
            name: "Snepvangers Installatiewerken",
            website: "",
            address: "Rustenburgstraat 6, 4881 DN Zundert",
            phone: "0765977125",
            email: "",
          },
          {
            name: "Berg Installatie",
            website: "",
            address: "Bergsebaan 35, 4726 SB Heerle",
            phone: "0164241246",
            email: "",
          },
          {
            name: "Ghost Installatie",
            website: "",
            address: "Molenstraat 2, 4881 AB Zundert",
            phone: "0761234567",
            email: "",
          },
        ],
        skipped: [],
        raw: "",
        parsed: true,
        usage: { promptTokens: 1, completionTokens: 1, totalTokens: 2 },
        cutOff: false,
      }),
      lookupWebsites: async (args) => {
        asked = [...args.names];
        return {
          sites: [
            { name: "Snepvangers Installatiewerken", website: "https://snepvangers-installatiewerken.nl" },
            { name: "Berg Installatie", website: "https://www.telefoonboek.nl/berg" },
            { name: "Ghost Installatie", website: "https://ghost-installatie.nl" },
          ],
          usage: { promptTokens: 1, completionTokens: 1, totalTokens: 2 },
        };
      },
      fetchMention: async (url) => ({
        url,
        ok: true,
        status: 200,
        html: url.includes("snepvangers")
          ? `<a href="mailto:info@snepvangers-installatiewerken.nl">mail</a>`
          : "<p>Welkom</p>",
        text: url.includes("snepvangers")
          ? "Snepvangers Installatiewerken in Zundert"
          : url.includes("telefoonboek")
            ? "Berg Installatie staat in het telefoonboek"
            : "Welkom",
      }),
    });
    const saved = memory.read();
    const found = saved.payload.found as { name?: string; website?: string; email?: string }[];
    const snep = found.find((company) => company.name === "Snepvangers Installatiewerken");
    const berg = found.find((company) => company.name === "Berg Installatie");
    const ghost = found.find((company) => company.name === "Ghost Installatie");
    assert.equal(result.continue, true);
    assert.equal(saved.status, "running");
    assert.equal(saved.payload.stage, "review");
    assert.equal(saved.public_result, null);
    assert.deepEqual(asked, [
      "Snepvangers Installatiewerken",
      "Berg Installatie",
      "Ghost Installatie",
    ]);
    assert.match(snep?.website ?? "", /snepvangers-installatiewerken\.nl/);
    assert.equal(snep?.email, "info@snepvangers-installatiewerken.nl");
    assert.equal(berg?.website ?? "", "");
    assert.equal(ghost?.website ?? "", "");
  });

  it("fills a roofing list under the one local sponsor and drops the virtual office", async () => {
    let round = "";
    const memory = memoryAdmin(
      geminiJob("find", {
        tradeId: "roof",
        placeLabel: "Lisse",
        postcode4: "2161",
        jobText: "Lekkage plat dak repareren",
        context: {
          placeLabel: "Lisse",
          postcode4: "2161",
          lat: 52.25,
          lon: 4.55,
          tradeId: "roof",
          tradeLabel: "Dakdekkers",
          elementCodes: [],
          jobText: "Lekkage plat dak repareren",
          serviceKeywords: ["lekkage", "dak"],
        },
      }),
    );
    const findCompanies = async (args: {
      round?: string;
      jobText?: string;
      excludeNames?: readonly string[];
    }) => {
      round = args.round ?? "";
      if (args.round !== "fill") {
        return {
          companies: [
            {
              name: "Pieters Dakwerken",
              website: "https://pietersdakwerken.nl",
              address: "Heereweg 10, 2161 AB Lisse",
              phone: "0252411223",
              email: "",
              localMention: {
                organization: "FC Lisse",
                kind: "sport" as const,
                role: "sponsor",
                sourceUrl: "https://fclisse.nl/pieters",
              },
            },
          ],
          skipped: [],
          raw: "",
          parsed: true,
          usage: { promptTokens: 1, completionTokens: 1, totalTokens: 2 },
          cutOff: false,
          citations: ["https://fclisse.nl/pieters"],
        };
      }
      assert.match(args.jobText ?? "", /Lekkage plat dak repareren/);
      assert.ok(args.excludeNames?.includes("Pieters Dakwerken"));
      return {
        companies: [
          {
            name: "Le Noble Daken",
            website: "https://dakenenonderhoud.nl",
            address: "Vennestraat 56c, 2161 LE Lisse",
            phone: "0252798230",
            email: "andre@dakenenonderhoud.nl",
            serviceMatch: { matched: true, snippet: "platte daken", keywordsChecked: ["lekkage"] },
          },
          {
            name: "SVR Dakdekker",
            website: "https://svr-aannemingsbedrijf.nl",
            address: "Jagtlustkade 1c, 2171 AG Sassenheim",
            phone: "0640540707",
            email: "siemrijn@xs4all.nl",
            serviceMatch: { matched: true, snippet: "dakdekker", keywordsChecked: ["dak"] },
          },
          {
            name: "Dakservice van der Meer",
            website: "https://dakservicevdmeer.nl",
            address: "Rozenprieelstraat 25, 2012 ZC Haarlem",
            phone: "0683537080",
            email: "info@dakservicevdmeer.nl",
            riskFlags: ["geen bezoekadres"],
          },
          {
            name: "ASA Dakservice",
            website: "https://asadakservice.nl",
            address: "Bennebroekerdijk 246H, 2142 LE Cruquius",
            phone: "0627415173",
            email: "info@asadakservice.nl",
          },
          {
            name: "Dakbedekkingsbedrijf Ter Laak",
            website: "",
            address: "Gieterij 8, 2211 XK Noordwijkerhout",
            phone: "0252370910",
            email: "",
          },
        ],
        skipped: [],
        raw: "",
        parsed: true,
        usage: { promptTokens: 1, completionTokens: 1, totalTokens: 2 },
        cutOff: false,
        citations: ["https://dakenenonderhoud.nl/"],
      };
    };
    const first = await runGeminiFoundSlice({
      admin: memory.admin,
      store: { listMissions: async () => [] } as never,
      cells: {} as never,
      jobId: "11111111-1111-4111-8111-111111111111",
      screenSites: screenPassthrough,
      readDomainAge: async () => 12,
      fetchMention: clubPage,
      findCompanies,
    });
    const held = (memory.read().payload.found as Parameters<typeof cardFromFound>[0]["row"][])[0];
    const heldCard = held
      ? cardFromFound({
          id: "11111111-1111-4111-8111-111111111111",
          row: held,
          place: "Lisse",
          tradeId: "roof",
          observedAt: "2026-11-15T00:00:00.000Z",
        })
      : null;
    assert.equal(first.continue, true);
    assert.equal(memory.read().payload.stage, "fill");
    assert.equal(memory.read().public_result, null);
    assert.equal(heldCard?.name, "Pieters Dakwerken");
    assert.equal(heldCard?.status, "lokaal_verbonden");
    const second = await runGeminiFoundSlice({
      admin: memory.admin,
      store: { listMissions: async () => [] } as never,
      cells: {} as never,
      jobId: "11111111-1111-4111-8111-111111111111",
      screenSites: screenPassthrough,
      readDomainAge: async () => 12,
      fetchMention: clubPage,
      findCompanies,
    });
    const heldRun = memory.read();
    assert.equal(second.continue, true);
    assert.equal(heldRun.status, "running");
    assert.equal(heldRun.payload.stage, "review");
    assert.equal(heldRun.public_result, null);
    assert.equal(round, "fill");
    assert.ok((heldRun.payload.drops as string[]).some((line) => line.includes("van der Meer")));
    const returned = await runGeminiFoundSlice({
      admin: memory.admin,
      store: { listMissions: async () => [] } as never,
      cells: {} as never,
      jobId: "11111111-1111-4111-8111-111111111111",
      screenSites: screenPassthrough,
      readDomainAge: async () => 12,
      fetchMention: clubPage,
      findCompanies,
      reviewCompanies: async () => ({
        review: { companies: [] },
        usage: { promptTokens: 0, completionTokens: 0, totalTokens: 0 },
        cutOff: false,
      }),
    });
    const saved = memory.read();
    const published = saved.public_result as { companies?: { name?: string; email?: string }[] };
    assert.equal(returned.continue, false);
    assert.equal(saved.status, "ready");
    assert.deepEqual(
      published.companies?.map((company) => company.name),
      ["Pieters Dakwerken", "Le Noble Daken", "SVR Dakdekker"],
    );
    assert.equal(published.companies?.some((company) => company.name === "ASA Dakservice"), false);
  });

  it("remembers a local check for ninety days", () => {
    const now = Date.parse("2026-11-15T00:00:00.000Z");
    const roster = mergePlaceRoster({
      existing: null,
      postcode4: "2161",
      placeLabel: "Lisse",
      seeds: [],
      memberships: [],
      categoryCheck: { tradeId: "roof" },
      now,
    });
    assert.equal(freshCategoryCheck(roster, "roof", now + 1000), true);
    assert.equal(freshCategoryCheck(roster, "hvac", now + 1000), false);
    assert.equal(freshCategoryCheck(roster, "roof", now + 91 * 24 * 60 * 60 * 1000), false);
  });
});
