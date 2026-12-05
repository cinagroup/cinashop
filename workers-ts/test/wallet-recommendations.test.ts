import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { walletRecommendationMedia, walletRecommendationPictureInput, walletRecommendationPrice, walletRecommendationTitle, walletRecommendationsPage } from "@/services/product/WalletRecommendationsReadService";
import { ValidateException } from "@/utils/errors";

const parse = (query: string) => walletRecommendationsPage(new URLSearchParams(query));
describe("independent public wallet recommendations", () => {
  it("requires singular bounded page and exact ten-card limit, never an actor or legacy view", () => {
    expect(parse("page=1&limit=10")).toEqual({page:1,limit:10});
    expect(parse("limit=10&page=1000")).toEqual({page:1000,limit:10});
    for (const query of ["","page=1","limit=10","page=0&limit=10","page=01&limit=10","page=+1&limit=10",
      "page=1001&limit=10","page=1e2&limit=10","page=1.0&limit=10","page=1%0A&limit=10",
      "page=1&limit=010","page=1&limit=10%0A","page=1&limit=11","Page=1&limit=10",
      "page=1&page=2&limit=10","page=1&limit=10&limit=10","page%5B%5D=1&limit=10",
      "page=1&limit=10&uid=1","page=1&limit=10&view=member_level","page=1&limit=10&sort=asc"])
      expect(() => parse(query), query).toThrow(ValidateException);
  });

  it("preserves catalogued title and exact fixed cents without coercion", () => {
    expect(walletRecommendationPrice("0.00")).toBe("0.00");
    expect(walletRecommendationPrice("9999999999.99")).toBe("9999999999.99");
    expect(walletRecommendationPrice("12.3")).toBe("12.30");
    for (const value of ["-0.01","01.00","1.001","1e2","10000000000.00","1\n"," 1.00",12.30,null])
      expect(() => walletRecommendationPrice(value)).toThrow(ValidateException);
    expect(walletRecommendationTitle(" 商品  ")).toBe("商品");
    expect(walletRecommendationTitle("字".repeat(256))).toHaveLength(256);
    expect(walletRecommendationTitle("😀".repeat(256))).toBe("😀".repeat(256));
    for (const value of [""," ","a\u0000b","a\nb","字".repeat(257),3,null])
      expect(() => walletRecommendationTitle(value)).toThrow(ValidateException);
  });

  it("admits only conventional public media and canonical references pending persisted authority", () => {
    for (const value of ["/static/product.png","/statics/product.jpg","/uploads/商品.webp","https://cdn.example.com/p/a.webp?w=100&v=2",
      "https://cdn.example.com/image","https://cdn.example.com:443/image/商品.jpg"])
      expect(walletRecommendationPictureInput(value),value).toBe(value);
    expect(walletRecommendationPictureInput("/api/assets/19")).toBe("/api/assets/19");
    expect(walletRecommendationPictureInput("/api/assets/19?expires=1&signature=retired")).toBe("/api/assets/19");
    for (const value of [""," /static/product.png","/private/product.png","/api/assets/0","/api/assets/2147483648",
      "/kefuapi/assets/19","https://cdn.example.com/api/assets/19","/api%2fassets/19",
      "/static/../api/assets/19","/static/api%252fassets/a.png","/static/API/19.png",
      "/static/asset.svg","/static/asset.png?token=private","/static/asset.png?v=1&V=2","/static/asset.png#frag",
      "https://cdn.example.com/private.png?signature=old","https://user@cdn.example.com/p.png","http://cdn.example.com/p.png",
      "https://localhost/p.png","https://127.0.0.1/p.png","https://cdn.example.com:8443/p.png","//cdn.example.com/p.png",
      "data:image/png;base64,abc",null])
      expect(walletRecommendationPictureInput(value),String(value)).toBe("");
  });

  it("pairs only the admitted source with a fresh signed canonical preview or identical public picture", () => {
    const source = "/api/assets/19", now = 1_700_000_000_000, sig = "a".repeat(43);
    const picture = source + "?expires=1700000010&signature=" + sig;
    expect(walletRecommendationMedia(source,picture,now)).toEqual({image_source:source,image:picture});
    const empty = {image_source:"",image:""};
    for (const value of [source, picture+"\n", picture.replace("/19","/20"),picture.replace("1700000010","1700000000"),
      picture.replace(sig,"short"),picture+"&token=unexpected"]) expect(walletRecommendationMedia(source,value,now)).toEqual(empty);
    expect(walletRecommendationMedia(source+"?expires=1",picture,now)).toEqual(empty);
    expect(walletRecommendationMedia("/static/p.png","/static/p.png",now)).toEqual({image_source:"/static/p.png",image:"/static/p.png"});
    expect(walletRecommendationMedia("/static/p.png","/static/q.png",now)).toEqual(empty);
    expect(walletRecommendationMedia("/kefuapi/assets/19","/kefuapi/assets/19",now)).toEqual(empty);
  });

  it("keeps legacy hot and signed wallet consumers separately mounted; projection selects only persisted public fields", () => {
    const v2=readFileSync("src/routes/v2/index.ts","utf8"),v1=readFileSync("src/routes/v1/index.ts","utf8");
    expect(v2).toContain('v2Routes.get("/user/wallet_recommendations", WalletRecommendationsController.read);');
    expect(v2).toContain('v2Routes.get("/user/wallet_overview", BuyerWalletReadController.privateBuyerWalletResponse, authMiddleware({ force: true, readOnly: true }), BuyerWalletReadController.overview);');
    expect(v2).toContain('v2Routes.get("/user/wallet_history", BuyerWalletReadController.privateBuyerWalletResponse, authMiddleware({ force: true, readOnly: true }), BuyerWalletReadController.history);');
    expect(v1).toMatch(/\.get\("\/product\/hot", authMiddleware\(\{ force: false \}\), ProductController\.productHot\)/);
    const s=readFileSync("src/services/product/WalletRecommendationsReadService.ts","utf8");
    expect(s).toContain("REPEATABLE READ, READ ONLY");expect(s).toContain("publicOrdinaryProductIdentitySql()");
    expect(s).toContain("eq(storeProduct.isVipProduct, 0)");expect(s).toContain("eq(storeProduct.isHot, 1)");
    expect(s).toContain("eq(storeProduct.pid, 0)");expect(s).toContain(".orderBy(desc(storeProduct.sort), desc(storeProduct.id))");
    expect(s).toContain("{ strictOwners: true }");expect(s).toContain("publicProductPictures(tx");
    for (const forbidden of [".select()", "storeProduct.cost","storeProduct.vipPrice","userDao","tokenCache","PublicCatalogService","fetch("])
      expect(s).not.toContain(forbidden);
  });
});
