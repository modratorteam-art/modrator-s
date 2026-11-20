import { test, expect } from "vitest";
import { demoAdsDefinition, validateDefinition } from "@/core/workflow";
test("demo valid", () => expect(validateDefinition(demoAdsDefinition())).toEqual([]));
