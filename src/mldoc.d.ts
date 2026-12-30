declare module "mldoc" {
  const pkg: {
    Mldoc: {
      parseJson(content: string, config: string): string;
    };
  };
  export default pkg;
}
