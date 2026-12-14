import { describe, expect, it } from "vitest";
import { amountProblem, cleanBarcode, portion, productFrom } from "../nutrition/barcode";

const off = (product: Record<string, unknown>, status = 1) => ({ status, product });
const beans = {
  product_name: "Baked Beanz",
  brands: "Heinz, Kraft Heinz",
  nutrition_data_per: "100g",
  serving_quantity: 207.5,
  nutriments: { proteins_100g: 4.7, carbohydrates_100g: 12.5, fat_100g: 0.2 },
};

describe("cleanBarcode", () => {
  it("accepts real EAN-13, EAN-8 and UPC-A codes", () => {
    expect(cleanBarcode("5000157024671")).toBe("5000157024671");
    expect(cleanBarcode("5000 1570 24671")).toBe("5000157024671");
    expect(cleanBarcode("96385074")).toBe("96385074");
    expect(cleanBarcode("036000291452")).toBe("036000291452");
  });
  it("refuses a wrong check digit, letters and odd lengths", () => {
    expect(cleanBarcode("5000157024672")).toBeNull();
    expect(cleanBarcode("50001570246a1")).toBeNull();
    expect(cleanBarcode("1234567")).toBeNull();
    expect(cleanBarcode("1234567890")).toBeNull();
    expect(cleanBarcode("")).toBeNull();
  });
});

describe("productFrom", () => {
  it("reads name, first brand, per 100g and the serving", () => {
    expect(productFrom(off(beans), "5000157024671")).toEqual({
      code: "5000157024671", name: "Baked Beanz", brand: "Heinz", unit: "g",
      per100: { proteinG: 4.7, carbsG: 12.5, fatG: 0.2 }, servingAmount: 208,
    });
  });
  it("knows a drink is per 100ml", () => {
    expect(productFrom(off({ ...beans, nutrition_data_per: "100ml" }), "x")?.unit).toBe("ml");
  });
  it("never fills a gap: any macro missing means no product", () => {
    expect(productFrom(off({ ...beans, nutriments: { proteins_100g: 4.7, carbohydrates_100g: 12.5 } }), "x")).toBeNull();
    expect(productFrom(off({ ...beans, nutriments: {} }), "x")).toBeNull();
  });
  it("refuses impossible numbers, a missing name or a not-found reply", () => {
    expect(productFrom(off({ ...beans, nutriments: { proteins_100g: 60, carbohydrates_100g: 60, fat_100g: 1 } }), "x")).toBeNull();
    expect(productFrom(off({ ...beans, nutriments: { proteins_100g: -1, carbohydrates_100g: 1, fat_100g: 1 } }), "x")).toBeNull();
    expect(productFrom(off({ ...beans, product_name: "  " }), "x")).toBeNull();
    expect(productFrom(off(beans, 0), "x")).toBeNull();
    expect(productFrom(null, "x")).toBeNull();
  });
  it("leaves out a silly serving size", () => {
    expect(productFrom(off({ ...beans, serving_quantity: 0 }), "x")?.servingAmount).toBeNull();
    expect(productFrom(off({ ...beans, serving_quantity: 9000 }), "x")?.servingAmount).toBeNull();
  });
});

describe("portion", () => {
  it("scales per 100 to the amount, in whole grams", () => {
    expect(portion({ proteinG: 4.7, carbsG: 12.5, fatG: 0.2 }, 200)).toEqual({ proteinG: 9, carbsG: 25, fatG: 0 });
    expect(portion({ proteinG: 25, carbsG: 0, fatG: 3.3 }, 100)).toEqual({ proteinG: 25, carbsG: 0, fatG: 3 });
  });
  it("checks the amount", () => {
    expect(amountProblem(150)).toBeNull();
    expect(amountProblem(0)).not.toBeNull();
    expect(amountProblem(2.5)).not.toBeNull();
    expect(amountProblem(null)).not.toBeNull();
  });
});
