import { ZodType } from "zod";

export type ToolDefinition<I, O> = {
  id: string;
  description: string;
  inputSchema: ZodType<I>;
  outputSchema: ZodType<O>;
  execute: (input: I) => Promise<O>;
};

export function createTool<I, O>(definition: ToolDefinition<I, O>) {
  return {
    ...definition,
    async run(input: I): Promise<O> {
      const parsedInput = definition.inputSchema.parse(input);
      const output = await definition.execute(parsedInput);
      return definition.outputSchema.parse(output);
    }
  };
}
