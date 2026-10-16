import { Equals, IsEmail, IsIn, IsString, Length, Matches, MaxLength } from 'class-validator';
export class LoginDto {
  @IsString() @Length(1, 60) slug!: string;
  @IsEmail() @MaxLength(160) email!: string;
  @IsString() @Length(1, 72) password!: string;
}
export class DemoDto {
  @IsIn(['lumbre', 'oliva']) slug!: string;
  @IsIn(['ADMIN', 'KITCHEN']) role!: string;
}
export class SignupDto {
  @IsString() @Length(1, 100) @Matches(/\S/) name!: string;
  @IsString() @Matches(/^[a-z0-9](?:[a-z0-9-]{1,58}[a-z0-9])$/) slug!: string;
  @IsEmail() @MaxLength(160) email!: string;
  @IsString() @Length(12, 72) password!: string;
  @Equals(true) acceptedTerms!: boolean;
}
